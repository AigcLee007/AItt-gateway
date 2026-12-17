//! Protect only Aittcoway's managed ChatGPT store. Native clients own their sessions.
use std::{io, path::Path};
pub(crate) const PREFIX: &[u8] = b"AW-ACCOUNT-1\n";
fn unavailable() -> io::Error {
    io::Error::other("无法解锁本机账号存储，请检查系统账户或钥匙串")
}
pub fn read(path: &Path) -> io::Result<String> {
    let bytes = std::fs::read(path)?;
    let clear = match bytes.strip_prefix(PREFIX) {
        Some(data) => transform(data, false)?,
        None => bytes,
    };
    String::from_utf8(clear).map_err(|_| unavailable())
}
pub fn seal(input: &str) -> io::Result<Vec<u8>> {
    if cfg!(any(windows, target_os = "macos")) {
        Ok([PREFIX, &transform(input.as_bytes(), true)?].concat())
    } else {
        Ok(input.as_bytes().to_vec())
    }
}
#[cfg(windows)]
fn transform(bytes: &[u8], encrypt: bool) -> io::Result<Vec<u8>> {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::{Foundation::LocalFree, Security::Cryptography::*};
    let input = CRYPT_INTEGER_BLOB {
        cbData: bytes.len().try_into().map_err(|_| unavailable())?,
        pbData: bytes.as_ptr().cast_mut(),
    };
    let mut out = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: null_mut(),
    };
    // DPAPI allocates the result with LocalAlloc. Scope is the current Windows user.
    unsafe {
        let ok = if encrypt {
            CryptProtectData(
                &input,
                null(),
                null(),
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        } else {
            CryptUnprotectData(
                &input,
                null_mut(),
                null(),
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        };
        if ok == 0 || out.pbData.is_null() {
            return Err(unavailable());
        }
        let result = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
        LocalFree(out.pbData.cast());
        Ok(result)
    }
}
#[cfg(target_os = "macos")]
fn transform(bytes: &[u8], encrypt: bool) -> io::Result<Vec<u8>> {
    use ring::{
        aead::*,
        rand::{SecureRandom, SystemRandom},
    };
    use security_framework::passwords::{get_generic_password, set_generic_password};
    const SERVICE: &str = "com.aittcoway.gateway";
    const ACCOUNT: &str = "managed-chatgpt-key-v1";
    let rng = SystemRandom::new();
    let secret = match get_generic_password(SERVICE, ACCOUNT) {
        Ok(key) => key,
        Err(e) if encrypt && e.code() == -25300 => {
            let mut key = vec![0; 32];
            rng.fill(&mut key).map_err(|_| unavailable())?;
            set_generic_password(SERVICE, ACCOUNT, &key).map_err(|_| unavailable())?;
            key
        }
        Err(_) => return Err(unavailable()),
    };
    let key = LessSafeKey::new(UnboundKey::new(&AES_256_GCM, &secret).map_err(|_| unavailable())?);
    if encrypt {
        let mut iv = [0; 12];
        rng.fill(&mut iv).map_err(|_| unavailable())?;
        let mut buf = bytes.to_vec();
        key.seal_in_place_append_tag(
            Nonce::assume_unique_for_key(iv),
            Aad::from(PREFIX),
            &mut buf,
        )
        .map_err(|_| unavailable())?;
        Ok([iv.as_slice(), buf.as_slice()].concat())
    } else {
        let iv = Nonce::try_assume_unique_for_key(bytes.get(..12).ok_or_else(unavailable)?)
            .map_err(|_| unavailable())?;
        let mut buf = bytes[12..].to_vec();
        Ok(key
            .open_in_place(iv, Aad::from(PREFIX), &mut buf)
            .map_err(|_| unavailable())?
            .to_vec())
    }
}
#[cfg(not(any(windows, target_os = "macos")))]
fn transform(_: &[u8], _: bool) -> io::Result<Vec<u8>> {
    Err(unavailable())
}
#[cfg(all(test, windows))]
#[test]
fn account_vault_round_trip() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("store");
    let mut data = seal("fixture").unwrap();
    assert!(!data.windows(7).any(|w| w == b"fixture"));
    std::fs::write(&path, &data).unwrap();
    assert_eq!(read(&path).unwrap(), "fixture");
    data[PREFIX.len() + 2] ^= 1;
    std::fs::write(&path, &data).unwrap();
    assert!(read(&path).is_err());
}
