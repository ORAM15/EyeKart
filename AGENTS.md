# EyeKart: Codex lean mode

- Work only on the change Oram directly assigns to Codex. Do not pick up work from Gmail, Muse, the backlog, or unrelated files.
- Start with the named page, component, or files and their direct dependencies. Use targeted searches and short output. Broaden only when necessary to finish the assigned change.
- Make the smallest change that meets the request. Avoid unrelated refactors, dependency installs or upgrades, repeated scans, and long logs.
- Run the smallest meaningful check that proves the change. Broaden testing only when the affected behavior or repository requirements justify it. If a check can’t run, say so.
- If completing the task needs a materially broader change or a decision from Oram, stop at that boundary and explain why. Never deploy or merge unless Oram explicitly asks.
- Stop when the requested result is verified. Report what changed, what passed, and any remaining blocker briefly.
