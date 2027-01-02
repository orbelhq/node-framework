import { type Kernel, run } from "@orbelhq/node-framework";
import { CountNotes } from "../../../src/visits/application/count-notes.ts";

await run(({ route }: Kernel) => {
  route.post("/v1/note-counts", new CountNotes()).public().maxBody("51 MB");
});
