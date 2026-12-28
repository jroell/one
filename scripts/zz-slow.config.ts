import base from "./e2e.config.ts";

// The Mac is busy: the same setup with longer limits.
const [web] = base.targets;
export default {
  ...base,
  timeout: 900_000,
  targets: [
    { ...web, app: { ...web.app, command: { ...web.app.command, startupTimeout: 1_200_000 } } },
  ],
};
