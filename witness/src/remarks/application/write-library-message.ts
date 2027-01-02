import nodeConsole from "node:console";

/** As an installed package does. */
export class WriteLibraryMessage {
  async run(): Promise<void> {
    nodeConsole.warn("Library message");
  }
}
