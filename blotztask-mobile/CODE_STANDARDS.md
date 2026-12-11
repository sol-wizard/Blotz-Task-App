# Mobile Code Standards

- Don't change code to follow these rules on your own; suggest the change and apply it only when the user asks.
- Rules marked **(autocorrect)** are the exception: apply them yourself.
- When the check is done, tell the user every autocorrect change you made (file, line, rule).

## Naming

- Use one name per idea across the feature.
- Names say what a thing is or does; a function's name must match everything it does.
- No double negatives in names; name booleans positively.
- i18n keys are `camelCase`.

## File layout

- Imports: external packages first, then internal (`@/…` and relative), with one empty line between the two groups. **(autocorrect)**
- Inside a component or hook, keep this order: hooks → derived values → effects → functions and handlers → return; each group is its own block, separated by one empty line. **(autocorrect)**

## Types & syntax

- Never use `any`; use a concrete type, a generic or `unknown`.
- Don't create a separate type or interface unless it's used in more than 2 places, or in 2 places and it's complex.
- Make a prop required when every caller has a value for it.
- Check API fields that may be missing with `!= null`, not `!== null`, and mark them optional in the DTO.
- Parse dates first, then compare them with `date-fns` (`isSameMinute`, `isBefore`…); never compare raw API strings.
- Date boundaries must match the backend's rule exactly.

## State & components

- Work out values from existing state or props instead of adding new state.
- Don't add a constant, flag or variable that is used only once.
- Don't use `useCallback` unless something actually needs a stable reference.
- Extract JSX once it is copied a second time.
- Before writing or extracting a helper function, check whether a similar one already exists in the codebase and reuse it.
- Don't extract a simple helper that is repeated only twice; extract only when the logic is complex or it's used in more than 2 places.
- Before changing a default in `shared/components/`, check every caller; pass a prop if only your screen needs the change.

## Styling

- Use colours from `tailwind.config.js` or `theme.colors`, never hex codes.
- No arbitrary Tailwind values (`min-h-[317px]`).
- Use `className`; use inline `style` only for computed values.

## i18n

- Add every user-facing string to both `en` and `zh` in the same PR.
- Use the same `{{placeholder}}` names in both languages and at the call site.
- No layout tricks inside strings (leading spaces, padding characters).
- Every key in the `en` and `zh` JSON files must be used somewhere in the code; delete unused keys. **(autocorrect)**

## Data fetching & cache

- After a mutation, invalidate every cache that shows the data: Today, Deadlines, every selected day the task covers, the widget, and recurring occurrences.
- Optimistic updates: `cancelQueries` at the start of `onMutate`, invalidate in `onSettled`.

## Error handling

- Never swallow an error: a `catch` must show, fall back or report.
- `void promise` doesn't handle a rejection; add `.catch(...)`.
- Rely on the shared mutation toast; pass `meta.errorMap` for feature-specific messages.

## Comments

- Comments explain why, not what; delete AI-written comments that narrate the code.
- A `TODO` says what is missing and what it's waiting for.

## Assets

- Compress images before committing (under 100 KB).

## Before opening a PR

- Remove unused imports, routes, enum values and debug `console.log`s.
- Run `npx expo lint` and fix what it reports.
- Leave out unrelated changes (`package-lock.json` bumps, build settings, prototype files).
