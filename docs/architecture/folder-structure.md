# Mighty Stone Folder Structure

## Current Structure

```text
03 - Mighty Stone App/
  app/
    src/
      core/
        components/
        hooks/
        layouts/
        services/
        types/
        utils/
      firebase/
      modules/
        announcements/
        hr/
        projects/
        todos/
      routes/
      styles/
  docs/
    architecture/
      folder-structure.md
    product/
      mvp-plan.md
  firebase/
  ava/
  index.html
  index2.html
  index3.html
  index4.html
```

## Responsibility by Folder
- app/src/core: Shared app-wide building blocks.
- app/src/firebase: Firebase setup, auth helpers, Firestore references.
- app/src/modules: Domain features split by business module.
- app/src/routes: Route definitions, guards, and role mapping.
- app/src/styles: Design tokens and global styles.
- docs/product: Product scope and roadmap documents.
- docs/architecture: Technical design and architecture notes.
- firebase: Firebase local config files such as security rules and indexes.

## Naming Rules
- One feature per module folder under app/src/modules.
- Keep API and Firestore access code out of UI components.
- Keep reusable UI in core/components, not in module folders.

## Recommended Next Files
- app/src/firebase/config.ts
- app/src/routes/app-routes.tsx
- app/src/core/services/permissions.ts
- firebase/firestore.rules
- firebase/firestore.indexes.json
