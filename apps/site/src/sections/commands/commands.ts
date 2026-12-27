import { need } from "../../scripts/find.ts";
import { whenSeen } from "../../scripts/seen.ts";

const line = need("#how");

whenSeen(line, () => {
  line.classList.add("seen");
});
