# BLOCKED.md — things that need the owner

Carried forward automatically. Nothing here blocks development of the free, open-source product.

1. **npm account/token for publishing `ozerfly` to npm.** The package name is reserved in `package.json` (`name: ozerfly`) but publishing requires an npm account and a token. Per the "create no accounts" rule, this stays with the owner. Until then, installs come from GitHub Releases. *(Needed for: `npm publish`.)*
2. **Real-machine verification of Windows, macOS and Linux builds.** Downloading and double-clicking installers can only be confirmed by a human with hardware. Until then those platforms stay labelled experimental. *(Needed for: removing the experimental label.)*
3. **Demo GIF (optional).** No demo is advertised in the README; if the owner later wants one, recording a real task on a real machine with a real model key is the way. *(Needed for: optional media.)*
4. **Code-signing certificates** (Windows Authenticode, macOS Developer ID + notarisation). Both cost money, which is not allowed. *(Needed for: removing SmartScreen/Gatekeeper warnings.)*
5. **Hosted Pro plan go-live** ($29/mo or $290/yr, with saved-task replay prioritised): buying hosting, opening a payment account, and a production model API with its own key. All are money/account actions; the billing code will be built in test mode only in the private `ozerfly-cloud` repo. Nothing is advertised until it works. *(Needed for: launching the paid plan.)*
6. **Contributor Licence Agreement approval.** A draft is at [docs/CLA-draft.md](docs/CLA-draft.md); it needs owner review and approval before any outside code is accepted. *(Needed for: first external PR.)*
7. **Real-desktop verification of Linux.** CI proves the app runs on a virtual display; a human with a real desktop must confirm the AppImage end to end before the experimental label can drop. *(Needed for: removing the experimental label on Linux.)*
