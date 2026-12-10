import type { Meta, StoryObj } from "@storybook/react-vite";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { App, createAppInstance } from "@/app/App.tsx";
import { LayoutOverride, type ShellLayout } from "@/app/layouts/use-layout.ts";
import { fakeBackend } from "@/test/fake-backend.ts";
import { mockNotifications } from "./mock.ts";
import { NotificationsSourceContext } from "./notifications.tsx";

// The notifications with the mockup's four examples. The stories run the real app; the panel
// stories press the bell (and "Mark all as read") from an effect, as a person would.

type Mode = "panel" | "empty" | "allRead" | "screen" | "screenEmpty";

function Panel(props: { layout: ShellLayout; width: string; theme: "dark" | "light"; mode: Mode }) {
  const [now] = useState(() => Date.now());
  const root = useRef<HTMLDivElement>(null);

  const [app] = useState(() => {
    const backend = fakeBackend();

    backend.hasRefreshCookie = true;

    return createAppInstance({
      api: { fetch: backend.fetch, locks: null },
      queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
      history: createMemoryHistory({
        initialEntries: [props.mode.startsWith("screen") ? "/notifications" : "/wallets"],
      }),
      language: "uk",
    });
  });

  const items =
    props.mode === "empty" || props.mode === "screenEmpty"
      ? []
      : mockNotifications(app.i18n.t.bind(app.i18n), now);

  useEffect(() => {
    if (props.mode !== "panel" && props.mode !== "allRead") return;

    let opened = false;

    const timer = setInterval(() => {
      const document = root.current?.ownerDocument;
      const bell = root.current?.querySelector<HTMLButtonElement>("button[aria-label^=Сповіщення]");

      if (!opened && bell) {
        opened = true;
        bell.click();

        return;
      }

      if (props.mode === "allRead") {
        const all = [...(document?.querySelectorAll("button") ?? [])].find(
          (button) => button.textContent === "Позначити всі прочитаними",
        );

        if (all) {
          clearInterval(timer);
          all.click();
        }
      } else if (document?.querySelector("[role=dialog]")) {
        clearInterval(timer);
      }
    }, 150);

    return () => clearInterval(timer);
  }, [props.mode]);

  return (
    <div
      ref={root}
      data-theme={props.theme}
      className={`${props.width} h-175 shrink-0 transform-gpu overflow-auto rounded-12 border border-border bg-background text-foreground`}
    >
      <NotificationsSourceContext value={items}>
        <LayoutOverride value={props.layout}>
          <App instance={app} />
        </LayoutOverride>
      </NotificationsSourceContext>
    </div>
  );
}

/** The panel is portalled to the body, so its theme is the page's: one theme per story. */
function Single(props: {
  layout: ShellLayout;
  width: string;
  mode: Mode;
  theme: "dark" | "light";
}) {
  useEffect(() => {
    const html = document.documentElement;
    const before = html.dataset.theme;

    html.dataset.theme = props.theme;

    return () => {
      if (before === undefined) delete html.dataset.theme;
      else html.dataset.theme = before;
    };
  }, [props.theme]);

  return (
    <div className="p-6">
      <Panel {...props} />
    </div>
  );
}

function Both(props: { layout: ShellLayout; width: string; mode: Mode }) {
  return (
    <div className="flex flex-col gap-6 overflow-auto p-6">
      {(["dark", "light"] as const).map((theme) => (
        <Panel key={theme} {...props} theme={theme} />
      ))}
    </div>
  );
}

const meta = { title: "Screens/Notifications" } satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

export const DesktopPanelOpen: Story = {
  render: () => <Single layout="desktop" width="w-360" mode="panel" theme="dark" />,
};

export const DesktopPanelOpenLight: Story = {
  render: () => <Single layout="desktop" width="w-360" mode="panel" theme="light" />,
};

export const DesktopEmpty: Story = {
  render: () => <Both layout="desktop" width="w-360" mode="empty" />,
};

export const DesktopAllRead: Story = {
  render: () => <Single layout="desktop" width="w-360" mode="allRead" theme="dark" />,
};

export const DesktopAllReadLight: Story = {
  render: () => <Single layout="desktop" width="w-360" mode="allRead" theme="light" />,
};

export const Mobile390: Story = {
  render: () => <Both layout="mobile" width="w-97.5" mode="screen" />,
};

export const MobileEmpty390: Story = {
  render: () => <Both layout="mobile" width="w-97.5" mode="screenEmpty" />,
};
