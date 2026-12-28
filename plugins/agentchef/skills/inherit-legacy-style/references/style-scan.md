# Style Scan

## Method

In a POSIX shell (Git Bash on Windows):

```bash
rg --files -g '!node_modules' | head -200       # layout
git log --since="12 months ago" --name-only --pretty=format: | sort | uniq -c | sort -rn | head -30
```

Prefer files changed recently: they show current practice, not abandoned
habits. Count patterns with `rg -c` and compute shares.

## Rule template

```
## Naming
- Functions use snake_case verbs: `load_user`. (seen in 41 of 44 files)
## Errors
- Return Result objects; never raise across module borders. (31 of 36)
```

Each rule lists the evidence count so reviewers can challenge it.

## Conflict question template

"Two patterns exist: A in 48 percent, B in 44 percent. I suggest A because
it matches the newest files. Use A?"

## Do not

- Import your own preferences.
- Fix style in lines you are not changing.
- Edit generated or vendored code to match.
