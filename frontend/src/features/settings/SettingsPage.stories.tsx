import type { Meta, StoryObj } from "@storybook/react-vite";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { App, createAppInstance } from "@/app/App.tsx";
import { LayoutOverride, type ShellLayout } from "@/app/layouts/use-layout.ts";
import { fakeBackend } from "@/test/fake-backend.ts";

// The settings screen. The stories run the real app against an in-memory backend. The dialog
// stories press the button from an effect: `press` is the button's text, `nth` which one of
// several with that text (the "Змінити" next to the name is 0, the one next to the e-mail 1).

function makeApp() {
  const backend = fakeBackend();

  backend.hasRefreshCookie = true;

  return createAppInstance({
    api: { fetch: backend.fetch, locks: null },
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    history: createMemoryHistory({ initialEntries: ["/profile"] }),
    language: "uk",
  });
}

function Panel(props: {
  layout: ShellLayout;
  width: string;
  theme: "dark" | "light";
  press?: string;
  nth?: number;
}) {
  const [app] = useState(makeApp);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!props.press) return;

    const timer = setInterval(() => {
      const button = [...(root.current?.querySelectorAll("button") ?? [])].filter(
        (item) => item.textContent === props.press,
      )[props.nth ?? 0];

      if (button) {
        clearInterval(timer);
        button.click();
      }
    }, 150);

    return () => clearInterval(timer);
  }, [props.press, props.nth]);

  // transform-gpu makes this the containing block of fixed elements (the bottom bar).
  return (
    <div
      ref={root}
      data-theme={props.theme}
      className={`${props.width} h-250 shrink-0 transform-gpu overflow-auto rounded-12 border border-border bg-background text-foreground`}
    >
      <LayoutOverride value={props.layout}>
        <App instance={app} />
      </LayoutOverride>
    </div>
  );
}

function Both(props: { layout: ShellLayout; width: string }) {
  return (
    <div className="flex flex-col gap-6 overflow-auto p-6">
      {(["dark", "light"] as const).map((theme) => (
        <Panel key={theme} {...props} theme={theme} />
      ))}
    </div>
  );
}

/** Dialogs are portalled to the body, so their theme is the page's: one theme per story. */
function WithDialog(props: {
  theme: "dark" | "light";
  layout: ShellLayout;
  press: string;
  nth?: number;
}) {
  useEffect(() => {
    const html = document.documentElement;
    const before = html.dataset["theme"];

    html.dataset["theme"] = props.theme;

    return () => {
      if (before === undefined) delete html.dataset["theme"];
      else html.dataset["theme"] = before;
    };
  }, [props.theme]);

  return (
    <div className="p-6">
      <Panel
        layout={props.layout}
        width={props.layout === "mobile" ? "w-97.5" : "w-360"}
        theme={props.theme}
        press={props.press}
        {...(props.nth === undefined ? {} : { nth: props.nth })}
      />
    </div>
  );
}

const meta = { title: "Screens/Settings" } satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

export const Desktop1440: Story = { render: () => <Both layout="desktop" width="w-360" /> };

export const Tablet820: Story = { render: () => <Both layout="tablet" width="w-205" /> };

export const Mobile390: Story = { render: () => <Both layout="mobile" width="w-97.5" /> };

export const ChangeName: Story = {
  render: () => <WithDialog theme="dark" layout="desktop" press="Змінити" />,
};

export const ChangeNameLight: Story = {
  render: () => <WithDialog theme="light" layout="desktop" press="Змінити" />,
};

export const ChangeEmail: Story = {
  render: () => <WithDialog theme="dark" layout="desktop" press="Змінити" nth={1} />,
};

export const ChangeEmailMobile: Story = {
  render: () => <WithDialog theme="dark" layout="mobile" press="Змінити" nth={1} />,
};

export const ChangePassword: Story = {
  render: () => <WithDialog theme="dark" layout="desktop" press="Змінити пароль" />,
};

export const ChangePasswordMobile: Story = {
  render: () => <WithDialog theme="dark" layout="mobile" press="Змінити пароль" />,
};

export const DeleteAccountConfirm: Story = {
  render: () => <WithDialog theme="dark" layout="desktop" press="Видалити акаунт" />,
};

export const DeleteAccountConfirmMobile: Story = {
  render: () => <WithDialog theme="dark" layout="mobile" press="Видалити акаунт" />,
};

export const DeleteAccountConfirmLight: Story = {
  render: () => <WithDialog theme="light" layout="desktop" press="Видалити акаунт" />,
};
