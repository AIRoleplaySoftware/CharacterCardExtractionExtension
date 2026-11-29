# Character Card Extractor Extension

A browser extension for Chrome, Edge and Firefox that saves a JanitorAI character and its lorebook to a file on your computer. It works on **janitorai.com** / **jani.com**.

It can also recover a character whose definition the creator hid, as long as your signed-in account can still view the character. This is meant to only be used for people locked out of their JanitorAI account who need to get their own cards back from an alt. See [Recovering hidden definitions](#recovering-hidden-definitions).

Export formats:

- **AICC card** (`.aicc.png`), the default: the AICC card JSON inside the character's image (in both the `ccv3` and `chara` chunks), for apps and sites that read the AICC format.
- **AICC card** (`.aicc.json`): the same card as plain JSON.
- **SillyTavern card** (`.png`): a Character Card V2 inside the image (`chara` chunk).
- **SillyTavern card** (`.json`): Character Card V2 JSON.
- **Lorebook** (`.lorebook.json`): SillyTavern World Info. After a deep scan, **Separate books** saves each lorebook as its own file.

Everything runs in your browser with your own session. Nothing is uploaded and nothing is tracked.

## Installing

There are two ways to get the extension: download a prebuilt release, or build it yourself from source. Both load it unpacked (it isn't on the Chrome Web Store or addons.mozilla.org yet).

### Option A — download a release

Grab the latest ZIP from the [**Releases**](../../releases) page. Each release has two packages built from the same source:

- `card-extractor-<version>-chrome.zip` — for Chrome, Edge and Brave. Keeps the extension `key`, so the extension always gets the same ID.
- `card-extractor-<version>-firefox.zip` — for Firefox. The `key` is removed (Firefox ignores it) and the Firefox add-on ID is used instead.

**Chrome / Edge / Brave:** unzip the chrome package, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and choose the unzipped folder (the one with `manifest.json`).

**Firefox (121 or newer):** unzip the firefox package, open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and choose the `manifest.json` inside it. A temporary add-on is removed when Firefox closes; keeping it installed permanently requires signing through addons.mozilla.org.

### Option B — build from source (verify the code yourself)

The extension is plain JavaScript, HTML and CSS with no build step — nothing is minified or bundled, so what you load is exactly what's in the repo. Clone it and read it:

```powershell
git clone https://github.com/AIRoleplaySoftware/CharacterCardExtractionExtension.git
cd CharacterCardExtractionExtension
```

Optionally run the tests (needs Node):

```powershell
node --test test/*.test.mjs
```

You can **load the cloned folder directly** — no zip needed:

- **Chrome / Edge / Brave:** `chrome://extensions` → **Developer mode** → **Load unpacked** → pick the cloned folder.
- **Firefox:** `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on** → pick `manifest.json` in the cloned folder. (Firefox ignores the Chrome-only `key`, so it loads as-is.)

If you'd rather produce your own ZIPs (matching the releases), zip the extension files — everything except `test/` and `.git`:

```powershell
$files = 'manifest.json','README.md','LICENSE','src','assets'

# Chrome package (as-is)
Compress-Archive -Path $files -DestinationPath card-extractor-chrome.zip -Force

# Firefox package (same, but with the Chrome-only "key" removed)
New-Item -ItemType Directory firefox-build -Force | Out-Null
Copy-Item $files firefox-build -Recurse -Force
$m = Get-Content firefox-build/manifest.json -Raw | ConvertFrom-Json
$m.PSObject.Properties.Remove('key')
$m | ConvertTo-Json -Depth 20 | Set-Content firefox-build/manifest.json
Compress-Archive -Path firefox-build/* -DestinationPath card-extractor-firefox.zip -Force
```

Then load whichever ZIP as in Option A.

## Using it

1. Open a character on `janitorai.com/characters/...` (signed in).
2. Click **Extract card** in the bottom-right corner, then **Quick scan** (or **Deep scan** to also fetch JanitorAI lorebooks).
3. Untick any parts you don't want, then pick an export.

How fields map into an AICC card: JanitorAI's definition (its `personality` field) becomes `general_description`, the scenario becomes `world_setting_context`, the creator's bio becomes `metadata.notes`, the greeting and alternates become `dialogue.greetings`, example dialogue is split on `<START>` into `dialogue_examples`, and lorebook entries go into `world.worldbook_entries` with their keys, order, placement, probability and matching options preserved. JanitorAI has no appearance, behavior-rules or backstory fields, so those stay empty.

Private lorebooks (ones the creator didn't make public) can't be read; the panel says how many were skipped.

## Recovering hidden definitions

When a creator turns off "show definition", the fields are hidden from the public API, but JanitorAI still sends them to the model to run the character. If your account can view the character, the extension reads the definition back by opening a throwaway chat, sending one probe message, and asking JanitorAI to assemble the prompt with a dummy proxy (so no real model is called and no API credits are spent). The throwaway chat is deleted right after, and the delete is guarded so only the chat this created can be removed.

This happens automatically during a scan when a definition is hidden and the character still allows proxy connections. It does **not** bypass the creator's setting for characters your account can't already see — you only recover what you could already open.

The intended use is account recovery: if JanitorAI locks you out and you can't export your own cards, view them from an alt account and pull the originals back.

## License

[MIT](LICENSE).
