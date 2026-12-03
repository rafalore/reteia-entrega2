> [!INFO]
> This original Kimi skill now points to the canonical guide in `panel/docs/project/`. The canonical version is the source of truth; update it first, then keep this pointer in sync.

# Reteia PWA + App-Native Strategy

## Purpose

Define the mobile-first, PWA-first strategy for Reteia and ensure the same markup serves web users and future native-app users.

## When to use

Use whenever Reteia needs new UI screens/components, responsive work, offline capability, installable app behavior, or mobile-specific interactions.

## How to use

1. Read the canonical guide: `panel/docs/project/SKILL-reteia-pwa.md`.
2. Apply the PWA-first principle to every new screen or component.
3. Verify required files exist and pass Lighthouse PWA audit.
4. Test on real mobile browsers; plan Capacitor wrapping only after the PWA is stable.

## Link to canonical guide

**Canonical guide:** `../../panel/docs/project/SKILL-reteia-pwa.md`

**Related canonical docs:**
- `../../panel/docs/project/SKILLS_AND_MEMORY.md`
- `../../panel/docs/project/MEMORY.md`
- `../../panel/docs/project/BACKLOG.md`
