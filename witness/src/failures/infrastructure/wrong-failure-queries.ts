import type {
  FailureQueries,
  UnwritableView,
} from "../application/failure-queries.ts";

export class WrongFailureQueries implements FailureQueries {
  async getUnwritableAnswer(): Promise<UnwritableView> {
    return { size: Number.POSITIVE_INFINITY };
  }
}
