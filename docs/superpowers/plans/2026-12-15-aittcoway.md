# Aittcoway Implementation Plan

Goal — Deliver a dedicated AITTCO dashboard and an isolated Windows development build.
Architecture — React dashboard uses existing model-fetch and provider commands. Rust configuration directories and local development home are isolated from other gateway installations.
Tech Stack — React, TypeScript, Tauri 2, Rust, existing SQLite storage.

- [ ] Install Rust 1.95 and MSVC build tools from official signed downloads.
- [ ] Isolate app data in src-tauri/src/config.rs, choose independent profile id and default proxy port.
- [ ] Add src/lib/aittcoway.ts for four provider configuration builders with model/key validation.
- [ ] Test configuration generation, including TOML escaping and explicit save without activation.
- [ ] Add src/components/aittcoway/GatewayPage.tsx and gateway.css with key entry, real model list, four independent model selectors and connection state.
- [ ] Register gateway page in navigation, App and Sidebar. Preserve advanced management pages.
- [ ] Build frontend, run targeted tests and inspect UI at desktop and narrow widths.
- [ ] Build native binary and run with CC_SWITCH_TEST_HOME pointed at project sandbox.
- [ ] Record exact validation results and outstanding dependencies in docs/AITTCOWAY.md.
