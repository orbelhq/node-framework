import type { Action } from "../application/action.ts";
import type { MethodOf, NamedRead, Read } from "../application/read.ts";
import type { AnyView } from "../application/view.ts";
import type { FieldType } from "../domain/field-type.ts";
import { type Call, callOfAction, callOfRead } from "./call.ts";
import {
  Conditions,
  type Endpoint,
  type Method,
  type SuccessStatus,
} from "./endpoint.ts";
import { Route } from "./route.ts";

/** The addresses of a project. */
export class Router {
  readonly #endpoints: Endpoint[] = [];

  get<const Name extends string, One extends Read>(
    path: string,
    read: NamedRead<Name, One>,
    queries: { readonly [Only in Name]: MethodOf<One> },
  ): Route {
    return this.#add("GET", path, {
      call: callOfRead(read, queries),
      isRead: true,
    });
  }

  /**
   * A phone number or a name must not be written in an address, so this read
   * is a `POST` on `/search`.
   */
  search<const Name extends string, One extends Read>(
    path: string,
    read: NamedRead<Name, One>,
    queries: { readonly [Only in Name]: MethodOf<One> },
  ): Route {
    return this.#add("POST", `${path}/search`, {
      call: callOfRead(read, queries),
      isRead: true,
    });
  }

  post<
    const Ids extends readonly FieldType[] = [],
    Input extends FieldType | undefined = undefined,
    Shown extends AnyView | undefined = undefined,
  >(
    path: string,
    action: Action<Ids, Input, Shown>,
    status: SuccessStatus = 200,
  ): Route {
    return this.#add("POST", path, { call: callOfAction(action), status });
  }

  readonly patch: ForAction = (path, action) =>
    this.#add("PATCH", path, { call: callOfAction(action) });

  readonly delete: ForAction = (path, action) =>
    this.#add("DELETE", path, { call: callOfAction(action) });

  #add(method: Method, path: string, answer: Answering): Route {
    const conditions = new Conditions();
    this.#endpoints.push({
      status: 200,
      isRead: false,
      ...answer,
      method,
      path,
      conditions,
    });

    return new Route(path, conditions);
  }

  /** The core reads them once, when the project said them all. */
  get endpoints(): readonly Endpoint[] {
    return this.#endpoints;
  }
}

type ForAction = <
  const Ids extends readonly FieldType[] = [],
  Input extends FieldType | undefined = undefined,
  Shown extends AnyView | undefined = undefined,
>(
  path: string,
  action: Action<Ids, Input, Shown>,
) => Route;

interface Answering {
  readonly call: Call;
  readonly status?: SuccessStatus;
  readonly isRead?: boolean;
}
