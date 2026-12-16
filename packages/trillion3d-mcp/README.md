# @pasquelin/trillion3d-mcp

Lets your own AI agent drive the Trillion3D Editor open in your browser. Everything runs on your
computer: the editor page connects to this bridge on `127.0.0.1`, and your agent talks to the
bridge over MCP. The site that serves the editor receives nothing.

## Claude Code

Copy the command shown in the editor (Help › Connect an AI), which carries the site's address:

```sh
claude mcp add trillion3d -- npx -y @pasquelin/trillion3d-mcp --stdio --origin https://your-editor-site
```

Then, in the editor, turn on **Connect Claude** once. The status bar shows the AI as connected.

## Options

- `--origin <url>`: a site the editor is published on; the bridge lets in that page only (repeat
  the option for several sites). The development server, `http://localhost:5199` or the port `T3D_PORT` names, is always let in.
- `--stdio`: speak MCP on stdin/stdout (how an agent starts it). Without it the bridge serves MCP
  over HTTP on `http://127.0.0.1:5198/mcp`.
- Environment: `T3D_BRIDGE_PORT` (5198), `T3D_PORT` (5199, the editor's dev server), `T3D_BRIDGE_TOKEN` (a Bearer token required on `/mcp`),
  `T3D_EDITOR_ORIGINS` (more sites, comma separated), `T3D_CALL_TIMEOUT_MS` (60000, which it may only raise).
