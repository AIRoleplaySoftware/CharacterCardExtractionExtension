# Card Extractor

A browser extension for Chrome and Firefox that saves a JanitorAI character and its lorebook to a file on your computer. It works on **janitorai.com** / **jani.com**.

It can also recover a character whose definition the creator hid, as long as your signed-in account can still view the character. This is meant to only be used for people locked out of their JanitorAI account who need to get their own cards back from an alt. See [Recovering hidden definitions](#recovering-hidden-definitions).

Export formats:

- **AICC card** (`.aicc.png`), the default: the AICC card JSON inside the character's image (in both the `ccv3` and `chara` chunks), for apps and sites that read the AICC format.
- **AICC card** (`.aicc.json`): the same card as plain JSON.
- **SillyTavern card** (`.png`): a Character Card V2 inside the image (`chara` chunk).
- **SillyTavern card** (`.json`): Character Card V2 JSON.
- **Lorebook** (`.lorebook.json`): SillyTavern World Info. After a deep scan, **Separate books** saves each lorebook as its own file.

Everything runs in your browser with your own session. Nothing is uploaded and nothing is tracked.

## Installing

**Chrome / Edge:** open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and choose this folder (the one with `manifest.json`).

**Firefox (121 or newer):** open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and choose `manifest.json`. A temporary add-on is removed when Firefox closes. To keep it installed, the add-on has to be signed through addons.mozilla.org.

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
