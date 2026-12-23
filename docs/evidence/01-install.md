# Evidence 01: Amplify skill installed from the AWS Agent Toolkit

- **Date:** 2026-12-23 18:00 IST
- **CLI:** `aws-cli/2.44.7 Python/3.15.3 Darwin/27.2.0 source/arm64`
- **Agent:** Claude Code

```console
$ aws agent-toolkit add-skill --skill-name aws-amplify --agent claude-code
  Installed aws-amplify (v3) to Claude Code — ~/.claude/skills.

$ aws agent-toolkit list-installed-skills
{
    "skills": [
        {
            "agent": "Claude Code",
            "name": "aws-amplify",
            "path": "~/.claude/skills/aws-amplify/SKILL.md"
        }
    ]
}
```
