---
name: nitro-ui-missing-api
description: Use when NitroUI seems to be missing a feature, component prop, or API that an app needs, including JavaScript globals and Node modules such as crypto.
---

Check the installed SDK’s public types and docs for an equivalent API, then check newer releases. Use the existing API when available. If a newer release adds it, identify that version so the developer can consider an upgrade.

For `crypto` (`crypto.getRandomValues`, `crypto.randomUUID`, `crypto.subtle`, or Node's `createHash`), use `react-native-quick-crypto` instead of writing a polyfill or a JavaScript hashing function. The bundler warns when an app reads `crypto` and nothing sets it. Follow the Crypto section of `docs/runtime.md` beside `nitro-ui-cli/package.json` for the version to install and where to call `install()`.

If the capability belongs on a NitroUI component or API, prefer a small patch to the package that owns it. Save the patch with the app’s package manager so it survives a clean install.

For app-specific native functionality, follow [nitro-ui-native-code](../nitro-ui-native-code/SKILL.md) to create or extend an app-local module or native view.

After patching NitroUI, check the [issue tracker](https://github.com/margelo/nitro-ui/issues) for the same gap. With the developer’s approval, open an issue or add the use case to an existing one. Include the SDK version, what you patched, and why the app needs it. Include performance measurements if available.
