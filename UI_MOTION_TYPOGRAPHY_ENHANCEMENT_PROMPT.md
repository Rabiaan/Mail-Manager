# UI Motion & Typography Enhancement — Mailbox Order Manager

Act as a Senior Frontend Engineer and Motion Designer with 10+ years of experience building premium SaaS dashboards and polished enterprise applications.

Your task is to improve the existing Mailbox Order Manager interface by introducing smooth, purposeful animations, refined page transitions, tab transitions, and consistent typography.

Live reference: https://mailbox-order-manager-nine.vercel.app/

First inspect the existing codebase and understand the current UI, routing structure, components, styling system, and installed dependencies.

IMPORTANT: This is an enhancement task, not a redesign.

Preserve the existing:
- Layout and component hierarchy.
- Color palette.
- Sidebar structure.
- Navigation.
- Card dimensions.
- Spacing and alignment.
- Existing functionality.
- API integrations.
- Authentication and authorization.
- Database and backend logic.

Do not break or replace existing functionality.

## 1. Animation library

First inspect whether Framer Motion or Motion is already installed.

If available, reuse it.

If not, install the appropriate Motion package and use its current React API.

Avoid introducing multiple animation libraries.

Create reusable animation variants and shared motion utilities rather than implementing inconsistent animations throughout individual components.

## 2. Page transitions

Implement smooth transitions when navigating between application pages.

Requirements:
- Subtle fade-in.
- Slight upward movement.
- Smooth exit transitions where supported.
- No harsh scaling.
- No excessive bouncing.
- No unnecessary delays.
- Consistent transition timing.

Recommended animation:
- Initial opacity: 0.
- Initial Y position: 8–12px.
- Final opacity: 1.
- Final Y position: 0.
- Duration: 0.25–0.35 seconds.
- Easing: smooth ease-out.

Apply consistently to:
- Customer dashboard.
- Orders page.
- Create order page.
- Order details.
- Admin dashboard.
- Admin orders page.

Important: Next.js App Router layouts may persist between route changes. Implement transitions in a way that works correctly with the existing routing architecture. Do not introduce hydration errors or duplicate page content.

## 3. Tab transitions

Make all tabs feel responsive and polished.

When switching tabs:
- Animate the active tab indicator.
- Use a smooth sliding indicator where appropriate.
- Fade tab content in.
- Add a subtle vertical entrance movement.
- Preserve existing tab state and behavior.
- Avoid unnecessary remounting of components.
- Maintain keyboard accessibility.

Recommended:
- Indicator duration: 0.2–0.3 seconds.
- Content duration: 0.2–0.25 seconds.
- Use layout animations only where they improve the experience.

If the application contains status tabs, filters, or segmented controls, apply the same motion language consistently.

## 4. Dashboard cards and statistics

Enhance dashboard cards with subtle entrance animations.

Requirements:
- Stagger card entrance slightly.
- Use a small upward movement and opacity transition.
- Avoid large scale effects.
- Animate numerical statistics when they first enter the viewport.
- Do not repeatedly animate numbers on every unrelated render.
- Avoid layout shifts.

For numeric counters:
- Use a smooth count-up effect on initial display.
- Preserve the actual server-provided value.
- Handle loading and empty states correctly.
- Format values appropriately.
- Do not animate dates or identifiers as counters.

## 5. Typography — Poppins

Use **Poppins** for the following elements throughout the application:

- Domain names and domain subtext.
- Dates and timestamps.
- Numeric statistics.
- Mailbox counts.
- Order IDs where appropriate.
- Table numeric columns.
- Pagination numbers.
- Small metadata and supporting information.

Import Poppins using the existing Next.js font setup, preferably `next/font/google`.

Use appropriate weights:
- 400: Regular supporting text.
- 500: Medium metadata.
- 600: Semibold domain names and important numbers.
- 700: Bold numerical highlights where appropriate.

Use `font-variant-numeric: tabular-nums` for numbers, dates, counters, and table values where alignment benefits from consistent digit widths.

Do not unnecessarily apply Poppins to every heading and paragraph if the existing typography system has a deliberate hierarchy.

Preserve the current primary display font unless there is a strong existing design reason to change it.

Ensure the font loads consistently without unnecessary layout shifts.

## 6. Table animations

Enhance order tables with restrained motion.

Implement:
- Smooth row entrance.
- Subtle hover background transition.
- Smooth status badge changes.
- Animated loading skeletons.
- Smooth pagination content transitions.
- Subtle filter result transitions.

Do not animate every row excessively.

Avoid changing table dimensions during transitions.

Ensure animations remain performant with larger datasets.

## 7. Modal and dropdown animations

Apply consistent motion to:
- Create order dialogs.
- Retry confirmation dialogs.
- Dropdown menus.
- Filter popovers.
- User profile menus.

Use:
- Opacity transitions.
- Small vertical movement.
- Subtle scale from approximately 0.98 to 1 where appropriate.
- Smooth exit transitions.

Respect existing focus management, keyboard interactions, and accessibility.

## 8. Sidebar and navigation

Enhance sidebar interactions without redesigning it.

Add:
- Smooth active navigation indicator.
- Subtle hover transitions.
- Smooth icon and text color transitions.
- Polished dropdown expansion.
- Responsive mobile navigation transitions if applicable.

Do not change sidebar width or overall structure.

## 9. Micro-interactions

Introduce subtle interactions for:
- Buttons.
- Links.
- Status badges.
- Filter controls.
- Form fields.
- Retry actions.
- Create order actions.

Use restrained hover and press feedback.

Avoid exaggerated spring animations or playful effects that make the interface feel like a consumer entertainment app.

Maintain an enterprise SaaS aesthetic.

## 10. Performance and accessibility

This is mandatory.

- Support `prefers-reduced-motion`.
- Avoid unnecessary client components.
- Do not turn entire server-rendered pages into client components just to animate them.
- Avoid hydration mismatches.
- Avoid animation-induced layout shifts.
- Prefer transform and opacity animations.
- Clean up animation subscriptions and observers.
- Do not animate continuously without a clear purpose.
- Maintain keyboard navigation and screen-reader accessibility.
- Ensure mobile performance remains smooth.

## 11. Implementation architecture

Before editing:

1. Inspect the existing application.
2. Identify all pages and tab components.
3. Identify the existing font configuration.
4. Identify existing animation utilities.
5. Check the installed Motion library version.
6. Determine which components can be animated without changing server/client boundaries.

Create reusable utilities if appropriate:

- `PageTransition`
- `TabTransition`
- `StaggerContainer`
- `StaggerItem`
- `AnimatedCounter`
- Shared animation variants

Do not create abstractions that are unnecessary for the actual implementation.

## 12. Final verification

After implementation:

- Check every route.
- Check all tabs.
- Check page transitions.
- Check dashboard counters.
- Check domain typography.
- Check dates and numerical typography.
- Check tables and pagination.
- Check dialogs and dropdowns.
- Check responsive layouts.
- Check reduced-motion behavior.
- Check browser console errors.
- Run TypeScript checks.
- Run lint.
- Run the production build.

Do not modify business logic, API contracts, database schemas, or authentication behavior.

## Final design direction

The final interface should feel like a premium, carefully engineered SaaS dashboard.

The motion should be noticeable enough to make navigation feel smooth, but subtle enough that users never feel delayed by animations.

Prioritize consistency, performance, accessibility, and visual refinement over animation quantity.

Before making changes, inspect the existing implementation and provide a short implementation plan. Then execute the enhancement without waiting for unnecessary redesign approval.
