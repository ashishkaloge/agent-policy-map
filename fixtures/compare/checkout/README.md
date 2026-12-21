# Why do coding agents disagree about the package manager?

This small project deliberately gives its root and frontend different
instructions. You can inspect a single [TypeScript file](src/checkout.ts)
without installing an editor, signing in or calling an AI service.

Use Node.js 20 or newer. Start in an empty directory and stay there
for both comparisons. Running `npx` inside the CLI's own repository can
select the local package before it has been built. npm may need network
access to install the published preview.

```sh
git clone --depth 1 https://github.com/ashishkaloge/agent-policy-map.git
project=agent-policy-map/fixtures/compare/checkout
npx agent-policy-map@latest compare "$project/src/checkout.ts" --cwd "$project" --root "$project"
npx agent-policy-map@latest compare "$project/src/checkout.ts" --cwd "$project/src" --root "$project"
```

## Read the difference

| Launch directory | Agents reporting a possible conflict |
| --- | --- |
| Project root | Cursor IDE and GitHub Copilot CLI |
| `src` | Codex CLI, Cursor IDE and GitHub Copilot CLI |

[AGENTS.md line 4](AGENTS.md#L4) asks for pnpm across the workspace.
[src/AGENTS.md line 3](src/AGENTS.md#L3) asks for npm in the frontend.
[Codex walks from the root to the launch directory](https://developers.openai.com/codex/guides/agents-md/).
Changing `--cwd` brings both files into that path. The target stays the same.

[Claude Code](https://code.claude.com/docs/en/memory#agents-md) has its
own [CLAUDE.md](CLAUDE.md) here, so the default model skips the AGENTS.md
fallback. The [Cursor rule](.cursor/rules/checkout.mdc) matches the TypeScript
file. The [Copilot rule](.github/instructions/python.instructions.md)
only matches Python files.

Check the package manifests, lockfiles and CI commands before changing
either rule. A separate frontend might intentionally use a different tool.
The scanner cannot decide that for you.

## Check a change in a script

Add `--json` to either command. Read each agent's `diagnostics` and look
for `possible-conflict`. A successful command can still have warnings.
Keep reports private when scanning your own repository.

Version 0.1.2 adds line numbers and excerpts from the matching instructions.
If you have 0.1.1, you can check the same result with a source build.
From the same starting directory, run these commands.

```sh
cd agent-policy-map
npm ci
npm run build
cd fixtures/compare/checkout
node ../../../dist/cli.js compare src/checkout.ts --cwd src --root .
```

Look for `./AGENTS.md:4` and `./src/AGENTS.md:3`. The earlier cache note
on line 3 of the root file mentions pnpm without requiring anyone to use it.
