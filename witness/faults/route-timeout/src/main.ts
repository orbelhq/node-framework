import { type Kernel, run } from "@orbelhq/node-framework";
import { pauseQueries } from "../../../src/pauses/application/pause-queries.ts";
import { TimedPauseQueries } from "../../../src/pauses/infrastructure/timed-pause-queries.ts";

await run(({ route }: Kernel) => {
  route
    .get(
      "/v1/long-pauses/{seconds}",
      pauseQueries.getPause,
      new TimedPauseQueries(),
    )
    .public()
    .timeout("301 seconds");
});
