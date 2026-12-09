import type { Preview } from "@storybook/react-vite";
import { I18nextProvider } from "react-i18next";
import { createI18n } from "../src/i18n/index.ts";
import { useEffect } from "react";
import { applyTheme, initTheme, type Theme } from "../src/theme/theme.ts";
import "../src/index.css";

// Same start-up as the app: dark unless the saved theme says otherwise.
initTheme();

const i18n = createI18n();

/** Tells theme subscribers (the shell's profile card) when the toolbar changes the theme. */
function ThemeSync({ theme }: { theme: Theme }) {
  useEffect(() => applyTheme(theme), [theme]);

  return null;
}

const preview: Preview = {
  parameters: {
    layout: "fullscreen",
    controls: { expanded: true },
  },
  globalTypes: {
    // Sets <html data-theme>, which is what portalled content (dialogs, menus) follows.
    theme: {
      toolbar: {
        title: "Theme",
        items: [
          { value: "dark", title: "Dark" },
          { value: "light", title: "Light" },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: "dark" },
  decorators: [
    (Story, context) => {
      const theme: Theme = context.globals["theme"] === "light" ? "light" : "dark";

      document.documentElement.dataset["theme"] = theme;

      return (
        <I18nextProvider i18n={i18n}>
          <ThemeSync theme={theme} />

          <Story />
        </I18nextProvider>
      );
    },
  ],
};

export default preview;
