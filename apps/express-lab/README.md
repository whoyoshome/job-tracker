# Express lab

> **A learning exercise, not a second backend.** The lab keeps its data in
> memory: everything is lost when the process stops. The real API is the
> NestJS application in [`apps/api`](../api).

The Job Tracker API is built with NestJS, which runs on top of Express. This
package uses Express 5 directly, without NestJS, to make visible what Express
does on its own and what NestJS adds on top of it. It implements a reduced
version of the `/applications` endpoints so the two can be compared on the
same contract.

It is fully independent: its own `package.json` and lockfile, no code shared
with `apps/api`, no database and no Docker service.

## Scope

What the lab exercises:

| Concept | Where |
| --- | --- |
| Application-level and route-level middleware, and their order | [`src/app.ts`](src/app.ts), [`src/middleware/`](src/middleware) |
| Routing with `express.Router()`, route parameters, `next('route')` | [`src/applications/router.ts`](src/applications/router.ts), [`test/lifecycle.test.ts`](test/lifecycle.test.ts) |
| Request and response: `req.params`, `req.query`, `req.body`, `req.is()`, `res.status().json()`, headers, `res.locals`, the `finish` event | The middleware and the router |
| Error handling: sync `throw`, rejected promises, `next(err)`, body parser errors, the four-parameter error handler, `res.headersSent` | [`src/middleware/error-handler.ts`](src/middleware/error-handler.ts), [`test/errors.test.ts`](test/errors.test.ts) |
| The request lifecycle, from `node:http` to `finish` | [`test/lifecycle.test.ts`](test/lifecycle.test.ts) |

What it deliberately leaves out: persistence, `PATCH`, pagination,
authentication, CORS, security headers, rate limiting and Swagger.

## Requirements and installation

- Node.js 26 (`engines` in `package.json`) and npm.
- No `.env`, no Docker and no SQL Server.

```powershell
cd apps/express-lab
npm ci
```

`npm ci` installs the exact versions in `package-lock.json`. The package pins
`express` to 5.2.1, the version NestJS uses in `apps/api` today. To check it
there, run `npm ls express` in `apps/api`.

## Commands

From `apps/express-lab`:

| Command | What it does |
| --- | --- |
| `npm run build` | Deletes `dist/` and compiles `src/` and `test/` with `tsc` |
| `npm start` | Runs the compiled server, `dist/src/server.js` (build first) |
| `npm test` | Builds, then runs `node --test` on the compiled `dist/test/**/*.test.js` |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | Oxlint with type-aware rules |
| `npm run format:check` | Prettier check of `src` and `test` (`npm run format` rewrites them) |

```powershell
npm run build
npm start                      # listens on port 3001
```

The port comes from `PORT` (default `3001`; an integer from 1 to 65535, or the
process stops at startup with a clear error):

```powershell
$env:PORT = '4000'; npm start
```

`npm test` always builds first, so it never runs stale JavaScript, and
`build` deletes `dist/` first, so a deleted test cannot keep running from an
old `.js` file. Stack traces point to the `.ts` lines thanks to source maps
(`--enable-source-maps`). There is no watch mode.

Tests use the native runner (`node:test` and `node:assert`) with Supertest,
not Jest. Each test builds its own app and its own empty store, so no state is
shared between tests, and nothing listens on a fixed port.

## Endpoints

| Method and path | Success | Errors |
| --- | --- | --- |
| `POST /applications` | `201` + application | `400`, `413`, `415` |
| `GET /applications?status=` | `200` + `{ items }` | `400` |
| `GET /applications/{id}` | `200` + application | `400`, `404` |
| `DELETE /applications/{id}` | `204`, no body | `400`, `404` |

A method or path that no route handles answers `404` (for example
`PATCH /applications/1`: `Cannot PATCH /applications/1`), with two exceptions
that Express's router answers by itself, with no code in the lab:

- **`HEAD`** on a path with a `GET` route runs the `GET` handler and sends its
  status and headers without the body: `HEAD /applications` is a `200`, and
  `HEAD /applications/1` is a `404` while application 1 does not exist.
- **`OPTIONS`** on a path with routes answers `200` with an `Allow` header
  that lists the methods registered for that path (`HEAD` included, because
  of the `GET` route), and the same list as a plain-text body:

  ```http
  OPTIONS /applications
  ```

  ```http
  HTTP/1.1 200 OK
  Allow: GET, HEAD, POST
  Content-Type: text/plain

  GET, HEAD, POST
  ```

  `OPTIONS /applications/1` lists `DELETE, GET, HEAD`. `OPTIONS` on a path
  with no routes, such as `/nope`, reaches `notFound` and is a `404`.

Every response carries an `X-Request-Id` header with a new UUID, and none
carries `X-Powered-By`.

**Fields**

| Field | Rule |
| --- | --- |
| `company`, `role` | Required non-empty strings, trimmed |
| `source` | Required: `linkedin`, `getonboard` or `other` |
| `status` | Optional: `applied` (default when omitted), `screening`, `interview`, `offer`, `rejected` or `withdrawn`; `null` is rejected |
| `appliedAt` | Required calendar date `YYYY-MM-DD` naming a real day (`2026-02-30` is rejected) |

Any other property is rejected. The response adds `id` and the `createdAt` and
`updatedAt` timestamps (ISO 8601, from the Node.js clock). Ids are canonical
positive integers up to 2147483647 (the API's `INT` range): `abc`, `0`, `007`
or `1.5` are a `400`. The list is ordered by `appliedAt` descending, then `id`
descending, and `status` is its only query parameter.

**Examples** (real responses from the lab; most headers are omitted, and only
the first example shows `X-Request-Id` and `Content-Type`):

```http
POST /applications
Content-Type: application/json

{ "company": "Acme", "role": "Backend Engineer", "source": "linkedin", "appliedAt": "2026-12-03" }
```

```http
HTTP/1.1 201 Created
X-Request-Id: 4bf9988e-0fc0-40e5-9026-f26e8b77434c
Content-Type: application/json; charset=utf-8

{
  "id": 1,
  "company": "Acme",
  "role": "Backend Engineer",
  "source": "linkedin",
  "status": "applied",
  "appliedAt": "2026-12-03",
  "createdAt": "2026-12-05T02:00:32.909Z",
  "updatedAt": "2026-12-05T02:00:32.909Z"
}
```

```http
GET /applications?status=interview
```

```http
HTTP/1.1 200 OK

{
  "items": [
    {
      "id": 2,
      "company": "Globex",
      "role": "Platform Engineer",
      "source": "getonboard",
      "status": "interview",
      "appliedAt": "2026-12-01",
      "createdAt": "2026-12-05T02:00:32.958Z",
      "updatedAt": "2026-12-05T02:00:32.958Z"
    }
  ]
}
```

`DELETE /applications/1` answers `204 No Content`; a later
`GET /applications/1` answers:

```http
HTTP/1.1 404 Not Found

{ "message": "Application 1 not found", "error": "Not Found", "statusCode": 404 }
```

With `curl.exe` from PowerShell, sending the body through stdin
(`--data-binary '@-'`) so its quotes need no escaping; in bash, use `curl`:

```powershell
'{"company":"Acme","role":"Backend Engineer","source":"linkedin","appliedAt":"2026-12-03"}' | curl.exe -i -X POST http://localhost:3001/applications -H "Content-Type: application/json" --data-binary '@-'
curl.exe -i http://localhost:3001/applications
```

The error responses are described in
[Errors and the HTTP contract](#errors-and-the-http-contract).

## Project structure

```
src/
  server.ts                  Entry point: config, store, logger, listen(), shutdown
  config.ts                  loadConfig(env): validates PORT once, at startup
  app.ts                     createApp({ log, store }): builds the app, no listen()
  http-error.ts              HttpError(status, message | messages) and the error body
  middleware/
    request-id.ts            New UUID per request: res.locals.requestId and X-Request-Id
    request-logger.ts        One access log line per request, on the 'finish' event
    require-json.ts          Route-level: 415 unless the body is declared as JSON
    not-found.ts             After every route: 404 "Cannot GET /x"
    error-handler.ts         Last: the JSON error body for every error
  applications/
    application.ts           Types and allowed values of the subset
    validation.ts            Hand-written validation of the id, the body and the query
    in-memory-store.ts       InMemoryApplicationStore: the didactic store
    router.ts                express.Router() with the four endpoints
test/
  support.ts                 recordingLog() and createTestApp() for the tests
  config.test.ts             PORT validation
  app.test.ts                createApp, X-Request-Id, access log, middleware order
  http-error.test.ts         The error body
  applications.test.ts       Endpoints, validation and the store
  errors.test.ts             404, parser errors, 500, headersSent
  lifecycle.test.ts          The order in which Express runs each piece
```

## How the app is built

### `createApp()`

[`createApp({ log, store })`](src/app.ts) returns an Express application
without listening on a port. An Express app is a function `(req, res)`, so
Supertest can pass requests to it directly (it opens an ephemeral port
itself), and the same function is what `server.ts` hands to `node:http`.

Middleware runs in the order it is registered, so the order in `createApp` is
the design:

1. `app.disable('x-powered-by')`: Express sends `X-Powered-By: Express` by
   default.
2. `requestId`: creates the id before anything else can need it.
3. `requestLogger(log)`: subscribes to the response's `finish` event.
4. `express.json({ limit: '100kb' })`: parses JSON bodies for every route.
   Other content types are skipped and leave `req.body` undefined.
5. `app.use('/applications', applicationsRouter(store))`: the routes, with
   `requireJson` as route-level middleware on `POST /`.
6. `notFound`: only requests that no route answered reach it.
7. `errorHandler(log)`: always last, so errors from every earlier piece
   reach it.

Moving `notFound` before the router, or the error handler before the router,
breaks dozens of tests; `requestId` and `requestLogger` could swap places,
because the logger reads the id later, on `finish`.

### `server.ts`

[`server.ts`](src/server.ts) is the only file with side effects. It calls
`loadConfig()`, creates the store and a logger that writes to stdout, calls
`app.listen(port)` (on all network interfaces, Node's default when no host is
given) and, on `SIGINT` (Ctrl+C) or `SIGTERM`, calls `server.close()`, which
stops accepting connections and lets in-flight requests finish.

### Dependencies are passed by hand

Express has no dependency injection container. `createApp` receives what it
needs as arguments:

- `log: (line: string) => void`: used by the access log and by the error
  handler. `server.ts` writes to stdout; the tests pass `recordingLog()`,
  which keeps the lines in an array so they can be asserted.
- `store: InMemoryApplicationStore`: used by the router. The tests in
  [`errors.test.ts`](test/errors.test.ts) pass a subclass whose `list()`
  rejects, to reach the error handler from a real route.

In NestJS the same wiring is declared with providers and constructor
injection, and the container builds the graph.

### The in-memory store: a didactic simplification

`InMemoryApplicationStore` keeps the rows in a `Map` inside one Node.js
process. That is enough to exercise routing and error handling, and nothing
more:

- the data is lost when the process stops;
- nothing is shared between processes, so two instances would disagree;
- there are no transactions, constraints or indexes;
- ids start at 1 again on every start.

Its methods are `async` on purpose, so the handlers `await` them as they would
await a database, and a rejected promise reaches the error handler as it
would with a real driver. It returns copies, so a caller cannot change a
stored row by mutating a response object.

## The request lifecycle

`POST /applications` with a valid JSON body, as recorded by
[`test/lifecycle.test.ts`](test/lifecycle.test.ts):

```
node:http 'request' event
  └─ app(req, res)                      the Express app is the request listener
       1. requestId                     res.locals.requestId, X-Request-Id     → next()
       2. requestLogger                 subscribes to res 'finish'               → next()
       3. express.json()                reads the stream, fills req.body         → next()
       4. /applications → router
            5. requireJson              415 unless the body is JSON              → next()
            6. async handler            validate → store.create → res.status(201).json(...)
  └─ res 'finish' → requestLogger writes: POST /applications 201 2.1ms id=…
```

- **No route matches:** the chain falls through to `notFound`, which calls
  `next(new HttpError(404, ...))`.
- **Something fails:** a synchronous `throw`, `next(err)` or, in Express 5, a
  rejected promise makes Express skip every remaining normal middleware and
  call the next error handler (a function with four parameters). A body
  parser error skips the router entirely.
- **`next('route')`:** skips the remaining handlers of the current route and
  continues with the next route that matches the same request.
- **A middleware that neither responds nor calls `next()`:** Express has
  nothing left to run, and neither Express nor `node:http` answers for it. The
  request stays open until the client gives up; no `finish` event fires and
  the access log writes nothing.

The access log line is written on `finish`, which fires once the response has
been handed to the operating system. A request whose connection closes before
that (a client timeout, for example) is not logged.

## Errors and the HTTP contract

Every error is answered by [`errorHandler`](src/middleware/error-handler.ts)
with the error body of the NestJS API:

```json
{ "message": "Application 1 not found", "error": "Not Found", "statusCode": 404 }
```

`message` is a string, or a list of strings for validation errors. The
handler decides as follows:

1. **Headers already sent** (`res.headersSent`): it is too late for a JSON
   body, so it calls `next(err)`, and Express's default handler closes the
   connection.
2. **`HttpError`**, thrown by the lab's own code: its status and body.
3. **A 4xx error raised by Express's own pieces** (body-parser, the router):
   its status is kept. They follow the convention of the `http-errors`
   package: `expose: true` marks a message that is safe to send. Without it,
   the client gets only the status text.
4. **Anything else:** a generic `500`, `{ "statusCode": 500, "message":
   "Internal server error" }`. The details, with the stack trace, the method,
   the URL and the request id, go to the injected log, never to the response.

The handler never reads `NODE_ENV`. That matters: without a custom error
handler, Express's default handler answers in HTML and, whenever `NODE_ENV` is
not `production`, includes the full stack trace with absolute file paths.

| Status | When | Example `message` |
| --- | --- | --- |
| `400` | Invalid body, query or id; a JSON body that is not an object | `["property salary should not exist", "company must be a non-empty string"]` |
| `400` | Malformed JSON (body-parser) | `"Unexpected end of JSON input"` |
| `400` | A route parameter that cannot be URL-decoded, such as `%E0` | `"Bad Request"` |
| `404` | No such id | `"Application 1 not found"` |
| `404` | No such route or method | `"Cannot PATCH /applications/1"` |
| `413` | JSON body over 100 kB (body-parser) | `"request entity too large"` |
| `415` | `POST` that does not declare a JSON body: a `Content-Type` other than `application/json`, or no body declared at all (see below) | `"Content-Type must be application/json"` |
| `415` | JSON with an unsupported charset (body-parser) | `"unsupported charset \"LATIN1\""` |
| `500` | Any unexpected error | `"Internal server error"` (no `error` field) |

**An empty `POST` is a `415` or a `400`, depending on its headers.**
`requireJson` asks `req.is('application/json')`, and `req.is()` only sees a
body when the request declares one, with `Content-Length` (even `0`) or
`Transfer-Encoding`. Real requests to the lab:

| Body declared | `Content-Type` | Answer | Sent, for example, by |
| --- | --- | --- | --- |
| None: no `Content-Length` and no `Transfer-Encoding` | None | `415` | `curl -X POST` |
| None | `application/json` | `415`: without a declared body, the `Content-Type` is ignored | `curl -X POST -H "Content-Type: application/json"` |
| `Content-Length: 0` | None | `415` | Supertest's `.post()` without `.send()` |
| `Content-Length: 0` | `application/json` | `400`: `express.json()` sets `req.body` to `{}`, and validation reports the four required fields | `fetch()` with `method: 'POST'`, a JSON `content-type` and no body |

In the second row the message names the `Content-Type` although the real
problem is the missing body. Every row is covered in
[`test/applications.test.ts`](test/applications.test.ts); the first two need
raw HTTP requests, because Supertest adds `Content-Length: 0` to an empty
`POST`.

Validation reports every problem at once, one message per field:

```http
POST /applications
Content-Type: application/json

{ "company": " ", "source": "newspaper", "appliedAt": "2026-02-30", "salary": 1 }
```

```http
HTTP/1.1 400 Bad Request

{
  "message": [
    "property salary should not exist",
    "company must be a non-empty string",
    "role must be a non-empty string",
    "source must be one of: linkedin, getonboard, other",
    "appliedAt must be a real calendar date in YYYY-MM-DD format"
  ],
  "error": "Bad Request",
  "statusCode": 400
}
```

Client errors (4xx) are not logged beyond their access log line.

## Express and NestJS

**Where the NestJS claims come from.** Everything said here about the lab is
checked by its tests and by real requests. The NestJS side was not exercised
with requests for this lab, so the important claims about it carry a tag with
their evidence:

- **(API tests)**: checked by the unit or E2E tests of `apps/api`.
- **(Nest source)**: deduced from reading the installed NestJS 11.2.12 code
  (`@nestjs/core`, `@nestjs/common`, `@nestjs/platform-express`); not checked
  with a request.
- **(docs)**: stated in the official NestJS documentation.
- **(API code)**: read in the code of `apps/api`.

### What each one is

**Express** is a minimal HTTP framework on top of `node:http`: a router and a
chain of middleware functions `(req, res, next)`. It has no opinion about how
an application is structured, how input is validated or how dependencies are
created; the application writes all of that.

**NestJS** is an application framework: modules, a dependency injection
container, decorators, and a request pipeline of guards, interceptors, pipes
and exception filters. It does not replace an HTTP framework; it runs on one
through an adapter. `apps/api` uses `@nestjs/platform-express`, so every
request to the API still goes through an Express app, created and configured
by NestJS.

| Responsibility | Express (this lab) | NestJS on Express (`apps/api`) |
| --- | --- | --- |
| HTTP server | `app.listen()` on `node:http` | The same, through `ExpressAdapter` |
| Body parsing | `app.use(express.json())`, explicit | Registered by NestJS (`express.json()` and `express.urlencoded()`) (Nest source) |
| Routing | `app.get(path, ...handlers)`, `Router` | Controller decorators; NestJS registers each method as an Express route (Nest source) |
| Validation | Hand-written (`validation.ts`) | `ValidationPipe` with class-validator DTOs |
| Response | `res.status().json()`, explicit | The handler returns a value; NestJS serializes it (`@HttpCode` sets the status) |
| Errors | `throw`, `next(err)` or a rejected promise → an error handler with four parameters | `HttpException` and exception filters |
| 404 for unknown routes | A final middleware written by hand (`notFound`) | Registered by NestJS (Nest source) |
| Dependencies | Passed by hand to `createApp` | DI container: providers and constructor injection |
| Configuration | `loadConfig()`, by hand | `@nestjs/config` with validation |
| Graceful shutdown | `server.close()` on signals, by hand | `app.enableShutdownHooks()` in `main.ts` |
| Build | `tsc` | `nest build` (`tsc` underneath) |

The other rows of the NestJS column describe the API's own code (API code)
and features of NestJS that its documentation describes (docs).

### Middleware, `MiddlewareConsumer` and interceptors

- **Express middleware** receives `req`, `res` and `next`. It runs in
  registration order and can end the response or call `next()`. It cannot see
  what a route handler "returns": Express handlers return nothing to Express,
  they write to `res`. To act after the response, a middleware has to
  subscribe to `res` events, as `requestLogger` does with `finish`, and then
  it sees only the status code and headers, not the data.
- **NestJS middleware**, registered with `MiddlewareConsumer`
  (`consumer.apply(...).forRoutes(...)`), has the same `(req, res, next)`
  signature and, by default, behaves like Express middleware (docs). It runs
  before guards, interceptors and pipes (docs), and it does not know which
  handler will run or what it will return. It is the NestJS equivalent of
  `requestId` and `requestLogger` here, with the same limits. One difference:
  NestJS catches an exception it throws and passes it only to the **global**
  exception filters, registered with `app.useGlobalFilters()` or the
  `APP_FILTER` provider. A filter bound with `@UseFilters()` to a controller
  or a method never sees it, even when the middleware runs for that
  controller's routes (docs). `apps/api` registers no middleware of its own
  (API code).
- **NestJS interceptors** are a different mechanism and have no equivalent in
  Express. An interceptor wraps the handler call: code before
  `next.handle()` runs before the handler, and `next.handle()` returns an
  Observable of the handler's result, so the interceptor can time the call,
  read or transform the returned value, or catch the handler's error (docs).
  That is where NestJS code observes a handler's result. Interceptors run only
  for requests that reach a route handler: a 404 for an unknown route or a
  body parser error never passes through them (Nest source).

### Controllers, routes, handlers and services

In Express a **route** is a method and a path with a chain of handlers,
registered on the app or on a `Router`; the **handler** does everything:
reads the request, validates, calls the store and writes the response.

In NestJS a **controller** groups route handlers as decorated methods. NestJS
registers each method as an Express route, but the method never touches
`res`: pipes transform and validate its arguments, and it returns a value.
Business logic lives in **services**, injected by the container.

| Lab | NestJS API |
| --- | --- |
| `applications/router.ts` | `ApplicationsController` |
| `applications/validation.ts` | DTOs with class-validator and the global `ValidationPipe` |
| `InMemoryApplicationStore` | `ApplicationsService` and the Sequelize model |
| `HttpError` | `HttpException` and its subclasses (`NotFoundException`, ...) |
| `errorHandler` | The global `DatabaseExceptionFilter` and NestJS's built-in exception handling |

### Error handling and exception filters

In Express an error, however it is raised, makes Express skip the normal
middleware and call the next error handler. If the application registers
none, Express's default handler answers in HTML.

In NestJS, errors raised inside its pipeline (in a guard, an interceptor, a
pipe or a handler) are caught by NestJS and passed to the **exception
filters** (docs). An error raised by a NestJS middleware is caught too, but
only the global filters see it (docs). None of them reach an Express error
handler. A filter can handle specific exception types, as the API's global
`DatabaseExceptionFilter` does for Sequelize errors (API code); anything left
goes to the built-in filter, which answers an `HttpException` with its body
(docs), anything unrecognized with a generic `500` (docs; API tests), and an
error that carries an HTTP status in the `http-errors` style (such as
body-parser's 413) with `{ statusCode, message }` (Nest source; the docs only
say that `http-errors` is partially supported).

Errors raised by Express itself, before NestJS's pipeline (the body parser,
or the router when it cannot decode a route parameter), are Express errors.
NestJS registers an Express error handler for them: it turns a `SyntaxError`
or `URIError` with status 400 into a `BadRequestException`, and sends every
other error to the same exception filters (Nest source).

### Order of execution

| Express (this lab) | NestJS (`apps/api`) |
| --- | --- |
| Application middleware, in registration order | Express middleware registered by NestJS (the body parsers) |
| Route-level middleware | NestJS middleware (`MiddlewareConsumer`) |
| Route handler | Guards |
| — | Interceptors, before `next.handle()` |
| — | Pipes (validation and transformation) |
| — | Route handler |
| — | Interceptors, on the returned value |
| `notFound` when no route answered | NestJS's 404 handler when no route matched |
| On error: the error handler | On error: the exception filters |

In both, an error skips the remaining steps of the normal path. The order of
the lab was recorded in [`test/lifecycle.test.ts`](test/lifecycle.test.ts).
The NestJS column comes from NestJS's documented request lifecycle (docs),
except the first row and the 404 row, which come from NestJS's code (Nest
source).

### Deliberate differences from the NestJS API

The lab keeps the API's status codes and error body where that is
reasonable, but it is not a copy. These differences are intentional:

| Case | NestJS API | Evidence for the API | Express lab |
| --- | --- | --- | --- |
| `text/plain` body | `400`: the body is not parsed and validation fails | API tests | **`415`**, from `requireJson` |
| Form body (`application/x-www-form-urlencoded`) | Parsed by the `express.urlencoded()` that NestJS registers, then validated like a JSON body | Nest source | **`415`**, from `requireJson` |
| `POST` without a body | `400`: `ValidationPipe` validates a missing body as `{}`, whatever the headers | Nest source | **`415`**, or `400` with `Content-Length: 0` and a JSON `Content-Type` (see [Errors and the HTTP contract](#errors-and-the-http-contract)) |
| Malformed JSON | `400`, `{ message, error, statusCode }` with a string message | API tests (the message being the parser's: Nest source) | Same status and shape |
| Body over 100 kB | `413`, `{ statusCode, message }` (no `error` field) | Nest source | `413`, `{ message, error: "Payload Too Large", statusCode }` |
| Undecodable route parameter (`%E0`) | `400`, `"Failed to decode param '%E0'"` | Nest source | `400`, `"Bad Request"`: the router's error does not mark its message as exposable |
| Unknown route or method | `404`, `"Cannot GET /x"` | Nest source | Same |
| Missing id | `404`, `"Application 42 not found"` | API tests | Same |
| Validation messages | class-validator's texts | API tests | The lab's own texts; same shape, one message per problem |
| Validation rules | Length limits in UTF-16 code units, dates from 0100-01-01 to 9999-12-31 | API tests | Non-empty text without length limits; any real date from 0000-01-01 |
| Unknown body property or query parameter | `400`, `"property x should not exist"` | API tests | Same |
| Fields | All columns, including follow-up date, contact, salary and notes | API code | `company`, `role`, `source`, `status`, `appliedAt` |
| `PATCH /applications/{id}` | Updates the application | API tests | Not implemented: `404 "Cannot PATCH /applications/1"` |
| Unexpected error | `500`, `{ statusCode, message: "Internal server error" }`, logged by NestJS's logger | API tests | Same body; logged to the injected `log` |
| Database unavailable | `503` | API tests | Not applicable: no database |
| Storage | SQL Server, through Sequelize | API code | **In memory**, lost on restart |
| `X-Request-Id` | Not sent | API code | Sent on every response |
| `X-Powered-By` | `Express` (NestJS keeps Express's default) | Nest source | Disabled |
| API documentation | Swagger at `/docs` | API code | None |

### Express 5 behavior the lab relies on

- A rejected promise returned by a handler or middleware reaches the error
  handler; Express 4 needed `try`/`catch` and `next(err)`.
- `req.body` is `undefined` when no parser handled the request (body-parser
  1.x, used with Express 4, set it to `{}`).
- The default `query parser` is `'simple'` (Node's `querystring`): a repeated
  parameter becomes an array, and nested objects are not parsed.
- Route paths use `path-to-regexp` 8.
- `res.status()` throws on an invalid status code.

All of them are in the Express 5 migration guide except the `path-to-regexp`
version, which comes from the installed `router` package that Express 5 uses.
