import { getMessages, mSource, onLocaleChange, type M } from "gt-react-native";

export type MessageResolver = M;

let current: M = mSource;
const refresh = () => {
  // Before GT is initialized (unit tests, early startup) this keeps the English source.
  getMessages().then(
    (resolve) => {
      current = resolve;
    },
    () => {},
  );
};
refresh();
onLocaleChange(refresh);

/**
 * Resolves a `msg()` message in the language on screen, at call time, for CarPlay code outside
 * React. Components use `useMessages()`. English until the catalog has loaded.
 */
export const m = ((message, values) => current(message, values)) as M;
