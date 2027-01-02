import type { Log, Router } from "@orbelhq/node-framework";
import { WriteLibraryMessage } from "../application/write-library-message.ts";
import { WritePrivateRemark } from "../application/write-private-remark.ts";
import { WriteRemark } from "../application/write-remark.ts";

export function remarkRoutes(route: Router, log: Log): void {
  route.post("/v1/remarks", new WriteRemark(log), 204).public();
  route.post("/v1/private-remarks", new WritePrivateRemark(log), 204).public();
  route.post("/v1/library-messages", new WriteLibraryMessage(), 204).public();
}
