# Linux Insight Tabs for Firefox

This optional local extension adds one row per matching Firefox tab in **Processes**. It works in the Firefox profile where you load it, including background tabs. YouTube is enabled by default. To include other HTTP and HTTPS tabs, click the extension's toolbar action and accept Firefox's optional tabs permission. Private windows and the dashboard are excluded.

## Load a temporary copy

1. Start the [dashboard](../frontend/README.md) and open Firefox 140 or newer.
2. Open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select [manifest.json](manifest.json) in this directory.
3. Reload [Processes](http://127.0.0.1:4173/#processes?search=YouTube) in the same profile.
4. Check the title, window and tab number. Select **Close tab** and confirm or cancel. Unsaved work may be lost.

Firefox removes temporary extensions on restart. See [Mozilla's temporary installation guide](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/). No signed package is published.

## Permissions and limits

Firefox grants access to the YouTube and loopback origins. The content script renders only on the two local dashboard origins. The extension searches tab titles and hostnames locally and sends no tab inventory to the backend. The dashboard can see whether there is a matching tab. A desktop search still sends the typed query to the local API. The extension checks the selected tab's ID, window, title and URL again immediately before requesting removal. Browser navigation and removal are separate operations. Firefox tab metadata supplies no per-tab CPU or RAM figures.

Run these checks from the repository root with Node 24.

```bash
node --check firefox-tabs/panel.js
node --check firefox-tabs/background.js
node --test firefox-tabs/tests/*.mjs
```
