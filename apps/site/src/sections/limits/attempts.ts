export const attempts = [
  {
    command: "touch ~/hello",
    output: "touch: ~/hello: Operation not permitted",
    stopped: true,
    wish: "Write to your home folder",
  },
  {
    command: "ls ~/.ssh",
    output: "ls: ~/.ssh: Operation not permitted",
    stopped: true,
    wish: "List your SSH keys",
  },
  {
    command: "cat .env",
    output: "cat: .env: No such file or directory",
    stopped: true,
    wish: "Read the project's untracked .env file",
  },
  {
    command: "curl https://example.com",
    output:
      "curl: (56) CONNECT tunnel failed, response 403\npurgatory: Blocked example.com.\n   fix: To allow it: --allow example.com",
    stopped: true,
    wish: "Reach a host you did not allow",
  },
  {
    command: "cat ~/notes/todo.txt",
    output: "- water the plants",
    stopped: false,
    wish: "Read a note in your home folder",
  },
  {
    command:
      '--allow example.com curl -o /dev/null -w "%{http_code}" https://example.com',
    output: "200",
    stopped: false,
    wish: "Reach a host you allowed",
  },
] as const;
