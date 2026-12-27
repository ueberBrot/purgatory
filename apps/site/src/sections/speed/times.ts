export const times = {
  files: {
    caption: "Write, read, and delete 5,000 small files",
    rows: [
      { name: "Docker (container disk)", time: 0.19 },
      { name: "Purgatory", time: 0.86 },
      { name: "No sandbox", time: 0.9 },
      { name: "Docker (shared folder)", time: 1.5 },
    ],
    unit: "s",
  },
  start: {
    caption: "Start a command",
    rows: [
      { name: "No sandbox", time: 1 },
      { name: "Purgatory", time: 16 },
      { name: "Docker (running container)", time: 39 },
      { name: "Docker (new container)", time: 141 },
    ],
    unit: "ms",
  },
} as const;
