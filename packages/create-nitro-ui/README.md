# Create NitroUI

Create a NitroUI app with a small application template, permanent iOS and Android projects, and upgradable build tools.

```sh
bunx create-nitro-ui MyApp
cd MyApp
bun run start
```

Press `i` or `a` in the dev server to build the app and open it in an iOS simulator or on Android. Press `shift+i` or `shift+a` to reopen the installed app without building.

Install Bun on a Mac or an x86-64 Linux or Windows host. iOS builds need an Apple Silicon Mac; Intel Macs, Linux and Windows support Android builds. iOS builds use Xcode 27; Android builds use JDK 17, Android SDK 36, NDK 29.0.14206865 and CMake 3.22.1. Use `--no-install` to generate files without installing dependencies. The destination must be empty; its name must start with a letter and contain only letters and numbers.

The starter uses `nitro-ui-renderer` for components and app registration, `nitro-ui-navigation` for its native bottom tabs, `nitro-ui-core` for `Platform`, `nitro-links` for `Linking`, `nitro-ui-glass` for its Liquid Glass button, and `nitro-ui-cli` for native build integration. See [NitroUI CLI](https://www.npmjs.com/package/nitro-ui-cli) for app configuration, builds, and upgrades.

The starter's `nitro-ui` agent skill points to the package README index in the installed CLI. Each SDK release includes every published workspace package with a `README.md` in the index, including optional packages.
