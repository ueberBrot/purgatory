const base = import.meta.env.BASE_URL.replace(/\/$/u, "");

export const docs = (page: string) => `${base}/docs/${page}/`;

export const home = `${base}/`;

export const github = "https://github.com/ueberBrot/purgatory";

export const blood = "https://blood-lang.org";

export const installScript = "https://ueberbrot.github.io/purgatory/install.sh";
