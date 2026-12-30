---
"purgatory": patch
---

A key from `--key` goes only into the headers that services usually read a key from, such as `Authorization` and `X-Api-Key`. If your service has a header of its own, name it: `--key MY_TOKEN:X-Team-Key@api.example.com`, or `header` in TypeScript.
