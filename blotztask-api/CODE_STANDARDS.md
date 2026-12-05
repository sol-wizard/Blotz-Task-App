# .NET Code Standards

- Don't change code to follow these rules on your own; suggest the change and apply it only when the user asks.
- Rules marked **(autocorrect)** are the exception: apply them yourself.
- When the check is done, tell the user every autocorrect change you made (file, line, rule).

## Naming

- Use one name per idea across the feature.
- A method's name must match everything it does
- No double negatives in names; name booleans positively.

## Formatting

- Run `dotnet format` before pushing. **(autocorrect)**
- Apply the IDE's suggestions (unused `using`s, collection expressions, simplifications). **(autocorrect)**

## Handlers

- Keep each handler self-contained: write its query inside it, even if a similar one exists elsewhere.
- Don't create a static helper class just to remove a small duplicated query.
- Aim for a single return point in `Handle`.

## Error handling & validation

- Throw the exception that maps to the status the app should get (`NotFoundException` 404, `ForbiddenException` 403, `ValidationException` 400, `InvalidOperationException` 409).
- Use different exception types or an error code when two errors need different messages in the app.
- Reject bad input with `ValidationException`; never quietly rewrite it.

## Security

- Take the user id from `HttpContext.Items["UserId"]`, never from the request.

## Config & deployment

- Add new required settings (`[Required]` + `ValidateOnStart()`) and model deployments to staging, then prod, before merging.
- List them under **Deploy** in the PR.

## Comments

- Comments explain why, not what; delete AI-written comments that narrate the code.
- A `TODO` says what is missing and what it's waiting for.

## Before opening a PR

- Remove unused code, enum values and debug logging. **(autocorrect)**
- Leave out unrelated changes (other projects' lockfiles, build settings, prototype files). **(autocorrect)**
