# Daily Sheet, Step 1 Handoff Spec: Short Task IDs and the Print View

**Companion to:** `Build_Plan.md` (data schema), `CLAUDE.md` (DO NOT list, Human Validation Zones), `Phase5_Handoff_Spec.md` (format this follows), and the design doc "Fused printable daily sheet and photo check-in" (Claude Doc, Dec 17–18, 2026).
**Status:** Drafted Dec 17, 2026 and signed off by Jeffrey the same night ("Apply and build"). App code is built on `daily-sheet-step-1`. The §1 migration is **not applied yet**: the Supabase MCP connection timed out on every try (project status read ACTIVE_HEALTHY, but no query got through). Apply it and run the §1 checks before relying on numbers or sheet records. The app code tolerates the missing schema: no `#` chips show, and Print falls back to "Print anyway".
**Base branch:** `phase-2-addendum-phase-5`. New work goes on `daily-sheet-step-1`.

---

## Scope

Step 1 of 3 from the design doc. No AI and no photos yet.

1. **Short task IDs:** every task gets a running number (`#142`) that never changes and is never reused.
2. **Print view:** a letter-size daily sheet built from today's tasks, printed from the browser.
3. **Sheet record:** each print saves what was on the page, so Step 2's photo check-in can map a photo back to exact tasks.
4. **Quote list:** a list of quotes in Settings; one prints at the top of each sheet.

**Out of scope here (Steps 2 and 3):** photo upload and reading, the `sheet-photos` bucket, the 30-day photo cleanup, `daily_reviews`, the voice or text follow-up, and adding a quote by saying "quote" in a note. Those need Phase 8's serverless Claude function.

---

## 1. Schema (needs Jeffrey's sign-off before it goes live)

Applied as one migration, `daily_sheet_step_1`, after checking the live schema with `list_tables` first (the live DB may be ahead of `Build_Plan.md`).

```sql
-- 1a. Per-user running counter. A counter (not max()+1) so a deleted
-- task's number is never handed out again.
alter table public.profiles add column task_counter integer not null default 0;

-- 1b. The short ID itself.
alter table public.tasks add column short_id integer;

-- 1c. Backfill existing tasks in the order they were created.
with numbered as (
  select id, row_number() over (partition by user_id order by created_at, id) as n
  from public.tasks
)
update public.tasks t set short_id = numbered.n from numbered where numbered.id = t.id;

update public.profiles p
set task_counter = coalesce((select max(short_id) from public.tasks t where t.user_id = p.id), 0);

alter table public.tasks alter column short_id set not null;
create unique index tasks_user_short_id_key on public.tasks (user_id, short_id);

-- 1d. Assign the next number on insert. The UPDATE ... RETURNING takes a
-- row lock on the profile, so two inserts at once can't get the same number.
create or replace function public.assign_task_short_id()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  update public.profiles
     set task_counter = task_counter + 1
   where id = new.user_id
  returning task_counter into new.short_id;
  return new;
end;
$$;

revoke execute on function public.assign_task_short_id() from anon, authenticated;

create trigger assign_short_id_on_insert
before insert on public.tasks
for each row execute function public.assign_task_short_id();

-- 1e. What each printed sheet held, for Step 2's photo check-in.
create table public.print_sheets (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references public.profiles(id) not null default auth.uid(),
  sheet_date  date not null,
  sheet_code  text not null,          -- e.g. '1218-A'; B, C... for reprints the same day
  manifest    jsonb not null,         -- ordered list, see §2.4
  created_at  timestamptz default now(),
  unique (user_id, sheet_date, sheet_code)
);

alter table public.print_sheets enable row level security;
create policy "Users can view own print sheets"   on public.print_sheets for select using (auth.uid() = user_id);
create policy "Users can insert own print sheets" on public.print_sheets for insert with check (auth.uid() = user_id);
create policy "Users can update own print sheets" on public.print_sheets for update using (auth.uid() = user_id);
create policy "Users can delete own print sheets" on public.print_sheets for delete using (auth.uid() = user_id);
```

**Checks after applying:** run the security advisor (the leaked-password warning stays parked, per Gotchas); insert a test task and confirm it gets the next number; delete it and confirm the next insert does not reuse that number; confirm `anon`/`authenticated` can't execute `assign_task_short_id()` directly.

**Things to know:**
- A user can't edit `short_id` from the app, because no screen writes it. Nothing at the DB level blocks an update; fine at single-user scale.
- `profiles.settings.quotes` (§3) is jsonb, so it needs no migration.
- Subtask IDs (`#142.1`) are not stored. They're the subtask's position in `tasks.subtasks`, worked out when the sheet prints and saved in the manifest. Reordering subtasks later doesn't break an old sheet, because Step 2 reads the manifest, not today's order.

---

## 2. Print view

### 2.1 Entry point
- A **Print today's sheet** button in the Today screen's header (`HomeSessionScreen.jsx`).
- It opens a new route, `print`, in `App.jsx`. The route renders without `AppShell` chrome, like the session flow does, with a small toolbar (Back, Print) that is hidden when printing.

### 2.2 Which tasks go on the sheet
- **Top 3:** exactly what the Today screen shows, from `useTopThree` (overrides included). Each row gets 3 focus circles.
- **Everything else today:** tasks not done and not in the Top 3 where `planned_date` is today, or `due_date` is today or earlier. Ordered by `rankTasks`.
- **Subtasks:** open subtasks print indented under their task as `#142.1`, `#142.2`. Done subtasks don't print.
- **Fit:** the sheet holds about 12 rows under Everything else today (subtasks count as rows). Past that, the last line reads "+N more in Fused" and those tasks go in the manifest as `printed: false`.

### 2.3 Layout (from the design doc mock-up)
Letter size, portrait, black and white friendly.
- **Header:** weekday and date, sheet code (`Sheet 1218-A`), and a QR code that holds the sheet's `id`.
- **Quote band:** one quote from the list (§3). With no quotes saved, the band is left out.
- **Left column:** Top 3 (checkbox, `#ID`, title, 3 focus circles), Everything else today (checkbox, `#ID`, title), then Notes (7 full-width lines, hint "write the task ID beside a note").
- **Right column:** Schedule (blank hour lines, 7 AM to 5 PM, no events printed), then Future Task (5 boxed rows, hint "new tasks you write here get added").
- **Evening review:** three stacked one-line prompts: "What I did right today", "What I could improve", "Highlight of the day".
- **Legend:** "Tick or fill = done · arrow = move to tomorrow · star = Top 3 tomorrow · circles = focus sessions".

### 2.4 Saving the sheet
Pressing Print first inserts a `print_sheets` row, then calls `window.print()`.
- `sheet_code`: `MMDD` plus the next free letter for that day (A, then B for a reprint).
- `manifest`: an ordered array, one entry per printed row:
  `{ "row": 1, "section": "top3" | "today" | "subtask", "task_id": "...", "short_id": 142, "subtask_index": null | 0, "title": "...", "printed": true }`
- If the insert fails, show the error and offer "Print anyway". The page still prints; it just can't be checked in by photo later.

### 2.5 Print CSS
- `@page { size: letter; margin: 0.4in; }`
- Under `@media print`: hide the toolbar and anything outside the sheet, force black text on white (dark mode must not reach the paper), no page break inside a section.
- Check in Chrome on desktop and in Safari's print preview on iPhone.

### 2.6 New dependency
- `qrcode` (npm) to draw the QR as an SVG in the browser. Small and widely used. Flagged here because it's the first new package since Phase 5.
- The print page is lazy-loaded (`React.lazy` in `App.jsx`), so `qrcode` stays out of the main bundle (main bundle grows about 6 kB; the print chunk is about 29 kB).

---

## 3. Quote list
- `profiles.settings.quotes`: an array of strings, read and written only through `useSettings` (its single-point-of-contact rule). Add `quotes: []` to `DEFAULT_SETTINGS`.
- **Settings:** a new "Daily sheet" section with the list, an Add box and a remove button per quote.
- **Which quote prints:** rotate through the list by date (day number modulo list length), so a reprint the same day shows the same quote and the next day moves on.

---

## 4. Short IDs in the app
- Show `#142` in small muted text on `TaskCard`, `AlsoTodayCard`, `TopThreeCard` and `TaskDetailPanel`, so paper and screen match.
- Full List search: a Search box in the filter bar. Typing `#142` or `142` finds that task; any other text matches the title.
- Capture and Edit don't show or ask for the number. It's assigned by the database.

---

## 5. Verification
- New `print_sheets` table has `user_id` and all four RLS policies (CLAUDE.md "What to Verify").
- No time-estimate field: the focus circles are a tally filled in after the fact, not an estimate, so they're exempt the same way `default_session_minutes` is. Nothing on the sheet asks how long a task will take.
- Title is still the only required field at capture.
- Top 3 on paper matches Top 3 on screen, including a manual override.
- Backfill: existing tasks numbered 1..N in created order with no gaps or repeats.
- Manual click-through: print with 0 quotes, 1 quote and several; print twice the same day (A then B); print with more than 12 rows; print with dark mode on.

---

## 6. Build order
1. Apply §1 after Jeffrey's sign-off; run the checks.
2. `short_id` display and `#142` search (§4).
3. Quote list in Settings (§3).
4. Print route, task selection and layout (§2.1–2.3, 2.5, 2.6).
5. Sheet record on Print (§2.4).
6. Click-through, then a pull request into `phase-2-addendum-phase-5` for review.
