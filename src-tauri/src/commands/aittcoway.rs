use futures::StreamExt;
use reqwest::header::{HeaderMap, HeaderValue, ACCEPT, AUTHORIZATION, CONTENT_TYPE};
use serde::Serialize;
use serde_json::Value;
use std::time::{Duration, Instant};
use std::{
    collections::HashMap,
    sync::{LazyLock, Mutex},
};
use tokio::sync::watch;

const BASE_URL: &str = "https://api.aittco.com";
const MAX_MODEL_BYTES: usize = 256;
const MAX_KEY_BYTES: usize = 4096;
const MAX_STREAM_BYTES: usize = 64 * 1024;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(25);

static ACTIVE_TESTS: LazyLock<Mutex<HashMap<String, watch::Sender<bool>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Protocol {
    Responses,
    Messages,
    ChatCompletions,
    Gemini,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AittcowayCallTestResult {
    pub response_time_ms: u128,
}

fn protocol_for_app(app: &str) -> Result<Protocol, String> {
    match app {
        "codex" => Ok(Protocol::Responses),
        "claude" | "claude-desktop" => Ok(Protocol::Messages),
        "workbuddy" => Ok(Protocol::ChatCompletions),
        "gemini" => Ok(Protocol::Gemini),
        _ => Err("不支持此客户端的连接测试".into()),
    }
}

fn validate_inputs<'a>(
    app: &str,
    model: &'a str,
    api_key: &'a str,
) -> Result<(Protocol, &'a str), String> {
    let protocol = protocol_for_app(app)?;
    let model = model.trim();
    let api_key = api_key.trim();
    if model.is_empty() || model.len() > MAX_MODEL_BYTES || model.chars().any(char::is_control) {
        return Err("模型 ID 为空、过长或格式无效".into());
    }
    if api_key.is_empty() || api_key.len() > MAX_KEY_BYTES || api_key.chars().any(char::is_control)
    {
        return Err("API Key 为空、过长或格式无效".into());
    }
    Ok((protocol, model))
}

fn request_url(base_url: &str, protocol: Protocol, model: &str) -> Result<reqwest::Url, String> {
    let mut url = reqwest::Url::parse(base_url).map_err(|_| "AITTCO 地址无效".to_string())?;
    match protocol {
        Protocol::Responses => url.set_path("/v1/responses"),
        Protocol::Messages => url.set_path("/v1/messages"),
        Protocol::ChatCompletions => url.set_path("/v1/chat/completions"),
        Protocol::Gemini => {
            let mut segments = url
                .path_segments_mut()
                .map_err(|_| "无法构建 Gemini 请求地址".to_string())?;
            segments.clear();
            segments
                .push("v1beta")
                .push("models")
                .push(&format!("{model}:streamGenerateContent"));
            drop(segments);
            url.query_pairs_mut().append_pair("alt", "sse");
        }
    }
    Ok(url)
}

fn request_body(protocol: Protocol, model: &str) -> Value {
    match protocol {
        Protocol::Responses => serde_json::json!({
            "model": model,
            "input": "Reply with OK.",
            "stream": true,
            "max_output_tokens": 16
        }),
        Protocol::Messages => serde_json::json!({
            "model": model,
            "messages": [{"role": "user", "content": "Reply with OK."}],
            "stream": true,
            "max_tokens": 16
        }),
        Protocol::ChatCompletions => serde_json::json!({
            "model": model,
            "messages": [{"role": "user", "content": "Reply with OK."}],
            "stream": true,
            "max_tokens": 16
        }),
        Protocol::Gemini => serde_json::json!({
            "contents": [{"role": "user", "parts": [{"text": "Reply with OK."}]}],
            "generationConfig": {"maxOutputTokens": 16}
        }),
    }
}

fn request_headers(protocol: Protocol, api_key: &str) -> Result<HeaderMap, String> {
    let mut headers = HeaderMap::new();
    let value = HeaderValue::from_str(api_key).map_err(|_| "API Key 格式无效".to_string())?;
    match protocol {
        Protocol::Messages => {
            headers.insert("x-api-key", value);
            headers.insert("anthropic-version", HeaderValue::from_static("2023-06-01"));
        }
        Protocol::Gemini => {
            headers.insert("x-goog-api-key", value);
        }
        Protocol::Responses | Protocol::ChatCompletions => {
            let authorization = HeaderValue::from_str(&format!("Bearer {api_key}"))
                .map_err(|_| "API Key 格式无效".to_string())?;
            headers.insert(AUTHORIZATION, authorization);
        }
    }
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
    headers.insert(ACCEPT, HeaderValue::from_static("text/event-stream"));
    Ok(headers)
}

fn has_text_delta(protocol: Protocol, event: &Value) -> bool {
    match protocol {
        Protocol::Responses => {
            event.get("type").and_then(Value::as_str) == Some("response.output_text.delta")
                && event
                    .get("delta")
                    .and_then(Value::as_str)
                    .is_some_and(|text| !text.is_empty())
        }
        Protocol::Messages => {
            event.get("type").and_then(Value::as_str) == Some("content_block_delta")
                && event.pointer("/delta/type").and_then(Value::as_str) == Some("text_delta")
                && event
                    .pointer("/delta/text")
                    .and_then(Value::as_str)
                    .is_some_and(|text| !text.is_empty())
        }
        Protocol::ChatCompletions => event
            .pointer("/choices/0/delta/content")
            .and_then(Value::as_str)
            .is_some_and(|text| !text.is_empty()),
        Protocol::Gemini => event
            .pointer("/candidates/0/content/parts/0/text")
            .and_then(Value::as_str)
            .is_some_and(|text| !text.is_empty()),
    }
}

#[tauri::command(rename_all = "camelCase")]
pub async fn test_aittcoway_call(
    request_id: String,
    app: String,
    model: String,
    api_key: String,
) -> Result<AittcowayCallTestResult, String> {
    if request_id.is_empty() || request_id.len() > 128 {
        return Err("连接测试请求 ID 无效".into());
    }
    let (protocol, model) = validate_inputs(&app, &model, &api_key)?;
    test_call_at(BASE_URL, request_id, protocol, model, api_key.trim()).await
}

async fn test_call_at(
    base_url: &str,
    request_id: String,
    protocol: Protocol,
    model: &str,
    api_key: &str,
) -> Result<AittcowayCallTestResult, String> {
    let url = request_url(base_url, protocol, model)?;
    let headers = request_headers(protocol, api_key)?;
    let client = reqwest::Client::builder()
        .timeout(REQUEST_TIMEOUT)
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("aittcoway")
        .build()
        .map_err(|_| "无法初始化连接测试".to_string())?;
    let (cancel, mut cancelled) = watch::channel(false);
    {
        let mut active = ACTIVE_TESTS
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if active.contains_key(&request_id) {
            return Err("此连接测试正在运行".into());
        }
        active.insert(request_id.clone(), cancel);
    }
    let _registration = ActiveTestRegistration(request_id);
    let started = Instant::now();
    let response = tokio::select! {
        _ = cancelled.changed() => return Err("连接测试已取消".into()),
        response = client.post(url).headers(headers).json(&request_body(protocol, model)).send() => {
            response.map_err(|error| {
                if error.is_timeout() {
                    "等待模型首段回复超时".to_string()
                } else {
                    "连接请求失败，请检查网络和服务状态".to_string()
                }
            })?
        }
    };
    let status = response.status();
    if !status.is_success() {
        return Err(match status.as_u16() {
            401 | 403 => format!("API Key 未通过验证（HTTP {status}）"),
            429 => "请求被限流或额度不足（HTTP 429）".into(),
            _ => format!("模型请求失败（HTTP {status}），请检查模型和协议兼容性"),
        });
    }

    let mut stream = response.bytes_stream();
    let deadline = tokio::time::Instant::now() + REQUEST_TIMEOUT;
    let mut pending = Vec::new();
    let mut received = 0usize;
    loop {
        let next = tokio::select! {
            _ = cancelled.changed() => return Err("连接测试已取消".into()),
            next = tokio::time::timeout_at(deadline, stream.next()) => {
                next.map_err(|_| "等待模型首段回复超时".to_string())?
            }
        };
        let Some(chunk) = next else { break };
        let chunk = chunk.map_err(|error| {
            if error.is_timeout() {
                "等待模型首段回复超时".to_string()
            } else {
                "读取模型回复失败".to_string()
            }
        })?;
        received += chunk.len();
        if received > MAX_STREAM_BYTES {
            return Err("模型回复超过连接测试限制".into());
        }
        pending.extend_from_slice(&chunk);
        while let Some(newline) = pending.iter().position(|byte| *byte == b'\n') {
            let line = String::from_utf8_lossy(&pending[..newline]).into_owned();
            pending.drain(..=newline);
            if let Some(data) = line.trim_end_matches('\r').strip_prefix("data:") {
                let data = data.trim();
                if let Ok(event) = serde_json::from_str::<Value>(data) {
                    if has_text_delta(protocol, &event) {
                        return Ok(AittcowayCallTestResult {
                            response_time_ms: started.elapsed().as_millis(),
                        });
                    }
                }
            }
        }
    }
    Err("请求已返回，但没有收到可识别的文本回复".into())
}

struct ActiveTestRegistration(String);

impl Drop for ActiveTestRegistration {
    fn drop(&mut self) {
        ACTIVE_TESTS
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .remove(&self.0);
    }
}

#[tauri::command(rename_all = "camelCase")]
pub async fn cancel_aittcoway_call(request_id: String) -> bool {
    ACTIVE_TESTS
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .get(&request_id)
        .is_some_and(|sender| sender.send(true).is_ok())
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn spawn_sse_server(delay: Duration) -> (String, tokio::task::JoinHandle<()>) {
        use axum::{http::Uri, response::IntoResponse, routing::any, Router};

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base_url = format!("http://{}", listener.local_addr().unwrap());
        let app = Router::new().fallback(any(move |uri: Uri| async move {
            tokio::time::sleep(delay).await;
            let event = if uri.path().starts_with("/v1/responses") {
                r#"{"type":"response.output_text.delta","delta":"OK"}"#
            } else if uri.path() == "/v1/messages" {
                r#"{"type":"content_block_delta","delta":{"type":"text_delta","text":"OK"}}"#
            } else if uri.path() == "/v1/chat/completions" {
                r#"{"choices":[{"delta":{"content":"OK"}}]}"#
            } else {
                r#"{"candidates":[{"content":{"parts":[{"text":"OK"}]}}]}"#
            };
            (
                [(axum::http::header::CONTENT_TYPE, "text/event-stream")],
                format!("data: {event}\n\n"),
            )
                .into_response()
        }));
        let task = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        (base_url, task)
    }

    #[test]
    fn each_client_uses_its_native_request_protocol() {
        assert_eq!(protocol_for_app("codex").unwrap(), Protocol::Responses);
        assert_eq!(protocol_for_app("claude").unwrap(), Protocol::Messages);
        assert_eq!(
            protocol_for_app("claude-desktop").unwrap(),
            Protocol::Messages
        );
        assert_eq!(
            protocol_for_app("workbuddy").unwrap(),
            Protocol::ChatCompletions
        );
        assert_eq!(protocol_for_app("gemini").unwrap(), Protocol::Gemini);
        assert!(protocol_for_app("other").is_err());
    }

    #[test]
    fn request_targets_are_fixed_to_aittcoway_protocol_routes() {
        assert_eq!(
            request_url(BASE_URL, Protocol::Responses, "model")
                .unwrap()
                .as_str(),
            "https://api.aittco.com/v1/responses"
        );
        assert_eq!(
            request_url(BASE_URL, Protocol::Messages, "model")
                .unwrap()
                .as_str(),
            "https://api.aittco.com/v1/messages"
        );
        assert_eq!(
            request_url(BASE_URL, Protocol::ChatCompletions, "model")
                .unwrap()
                .as_str(),
            "https://api.aittco.com/v1/chat/completions"
        );
        assert_eq!(
            request_url(BASE_URL, Protocol::Gemini, "model/a")
                .unwrap()
                .as_str(),
            "https://api.aittco.com/v1beta/models/model%2Fa:streamGenerateContent?alt=sse"
        );
    }

    #[test]
    fn request_credentials_and_stream_bodies_match_protocols() {
        assert_eq!(
            request_headers(Protocol::Messages, "secret").unwrap()["x-api-key"],
            "secret"
        );
        assert_eq!(
            request_headers(Protocol::Gemini, "secret").unwrap()["x-goog-api-key"],
            "secret"
        );
        assert_eq!(
            request_headers(Protocol::Responses, "secret").unwrap()[AUTHORIZATION],
            "Bearer secret"
        );
        assert_eq!(request_body(Protocol::Responses, "m")["stream"], true);
        assert_eq!(request_body(Protocol::Messages, "m")["max_tokens"], 16);
        assert_eq!(
            request_body(Protocol::Gemini, "m")["generationConfig"]["maxOutputTokens"],
            16
        );
    }

    #[test]
    fn malformed_or_unbounded_credentials_and_model_ids_are_rejected() {
        assert!(validate_inputs("codex", "  ", "secret").is_err());
        assert!(validate_inputs("codex", "model\nforged", "secret").is_err());
        assert!(validate_inputs("codex", "model", "secret\nforged").is_err());
        assert!(validate_inputs("codex", "model", &"x".repeat(MAX_KEY_BYTES + 1)).is_err());
    }

    #[test]
    fn recognizes_first_text_deltas_for_all_native_protocols() {
        assert!(has_text_delta(
            Protocol::Responses,
            &serde_json::json!({"type":"response.output_text.delta","delta":"OK"})
        ));
        assert!(has_text_delta(
            Protocol::Messages,
            &serde_json::json!({"type":"content_block_delta","delta":{"type":"text_delta","text":"OK"}})
        ));
        assert!(has_text_delta(
            Protocol::ChatCompletions,
            &serde_json::json!({"choices":[{"delta":{"content":"OK"}}]})
        ));
        assert!(has_text_delta(
            Protocol::Gemini,
            &serde_json::json!({"candidates":[{"content":{"parts":[{"text":"OK"}]}}]})
        ));
    }

    #[tokio::test]
    async fn streams_a_real_first_text_delta_for_each_protocol() {
        let (base_url, server) = spawn_sse_server(Duration::ZERO).await;
        for (index, protocol) in [
            Protocol::Responses,
            Protocol::Messages,
            Protocol::ChatCompletions,
            Protocol::Gemini,
        ]
        .into_iter()
        .enumerate()
        {
            let result = test_call_at(
                &base_url,
                format!("test-protocol-{index}"),
                protocol,
                "test-model",
                "fixture-key",
            )
            .await
            .unwrap();
            assert!(result.response_time_ms < 5000);
        }
        server.abort();
    }

    #[tokio::test]
    async fn cancellation_stops_a_waiting_stream() {
        let (base_url, server) = spawn_sse_server(Duration::from_secs(5)).await;
        let request_id = "cancel-test-call".to_string();
        let task = tokio::spawn({
            let request_id = request_id.clone();
            async move {
                test_call_at(
                    &base_url,
                    request_id,
                    Protocol::Responses,
                    "test-model",
                    "fixture-key",
                )
                .await
            }
        });
        for _ in 0..100 {
            if ACTIVE_TESTS
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner())
                .contains_key(&request_id)
            {
                break;
            }
            tokio::task::yield_now().await;
        }
        assert!(cancel_aittcoway_call(request_id).await);
        assert_eq!(task.await.unwrap().unwrap_err(), "连接测试已取消");
        server.abort();
    }
}
