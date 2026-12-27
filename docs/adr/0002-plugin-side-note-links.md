# Store Linked Note associations in plugin data

We store Linked Note paths inside the plugin's `data.json` and keep them updated via Obsidian's vault `rename` and `delete` events rather than writing metadata into Markdown frontmatter. This guarantees the plugin never silently mutates the user's vault notes or triggers unexpected sync conflicts on desktop and mobile.

## Consequences

- Creating a linked note produces a static Markdown snapshot and hands ownership of the file completely to the user.
- Linked Note relationships are not automatically indexed in YAML frontmatter for tools like Dataview unless the user chooses to add links inside the note manually.
