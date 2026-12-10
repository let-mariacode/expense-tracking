import { useId, useState, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import { Trash2 } from "lucide-react";
import { AlertDialog } from "radix-ui";
import { useTranslation } from "react-i18next";
import { Button } from "./button.tsx";
import { OVERLAY_CLASS } from "./dialog.tsx";
import { useReturnFocus } from "./return-focus.ts";
import { ErrorLine } from "./error-state.tsx";
import { Input } from "./input.tsx";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "./sheet.tsx";

/** Below Tailwind's `sm` breakpoint (40rem). */
const MOBILE_QUERY = "(max-width: 39.99rem)";

/** matchMedia is missing in some environments (jsdom); treat that as "not mobile". */
function mobileQuery(): MediaQueryList | undefined {
  return typeof window.matchMedia === "function" ? window.matchMedia(MOBILE_QUERY) : undefined;
}

function subscribe(onChange: () => void): () => void {
  const query = mobileQuery();

  query?.addEventListener("change", onChange);

  return () => query?.removeEventListener("change", onChange);
}

function useIsMobile(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => mobileQuery()?.matches ?? false,
    () => false,
  );
}

function SheetAction({ children }: { children: ReactNode }) {
  return <SheetClose asChild>{children}</SheetClose>;
}

function DialogCancel({ children }: { children: ReactNode }) {
  return <AlertDialog.Cancel asChild>{children}</AlertDialog.Cancel>;
}

function DialogAction({ children }: { children: ReactNode }) {
  return <AlertDialog.Action asChild>{children}</AlertDialog.Action>;
}

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm(): void;
  /** The confirm button stays disabled until the confirmation word is typed. */
  typedConfirmation?: boolean;
  /** "auto" is a sheet on narrow screens and a dialog otherwise. */
  presentation?: "auto" | "dialog" | "sheet";
}

/**
 * The content shared by both forms: icon, title, description, optional typed
 * confirmation and the two buttons. The caller supplies the Title and
 * Description elements and how each button is wrapped (so it closes the overlay).
 */
function ConfirmBody(props: {
  title: ReactNode;
  description: ReactNode;
  confirmLabel: string;
  typedConfirmation: boolean;
  Cancel: ComponentType<{ children: ReactNode }>;
  Confirm: ComponentType<{ children: ReactNode }>;
  onConfirm(): void;
}) {
  const { t } = useTranslation();
  const inputId = useId();
  const word = t("ui.confirmationWord");

  const [typed, setTyped] = useState("");

  const matches = typed.trim() === word;
  // Only after typing starts, so an empty field never shows an error.
  const mismatch = typed !== "" && !matches;

  return (
    <>
      <span className="flex size-14 items-center justify-center rounded-18 bg-destructive/14 text-destructive">
        <Trash2 aria-hidden className="size-6.5" strokeWidth={2} />
      </span>

      <div className="grid gap-2">
        {props.title}

        {props.description}
      </div>

      {props.typedConfirmation ? (
        <div className="grid w-full gap-1.5">
          <label htmlFor={inputId} className="text-13 font-semibold text-muted-foreground">
            {t("ui.confirmationLabel")}
          </label>

          <Input
            id={inputId}
            value={typed}
            placeholder={word}
            autoComplete="off"
            aria-invalid={mismatch || undefined}
            onChange={(event) => setTyped(event.target.value)}
          />

          {mismatch ? <ErrorLine>{t("ui.confirmationMismatch", { word })}</ErrorLine> : null}
        </div>
      ) : null}

      <div className="flex w-full gap-2.5">
        <props.Cancel>
          <Button variant="secondary" size="lg" className="flex-1">
            {t("ui.cancel")}
          </Button>
        </props.Cancel>

        <props.Confirm>
          <Button
            variant="dangerSolid"
            size="lg"
            className="flex-1"
            disabled={props.typedConfirmation && !matches}
            onClick={props.onConfirm}
          >
            {props.confirmLabel}
          </Button>
        </props.Confirm>
      </div>
    </>
  );
}

/**
 * "Are you sure?" for destructive actions: a Radix AlertDialog (max 440 wide)
 * or, on mobile, a bottom Sheet with the same content.
 */
export function ConfirmDialog(props: ConfirmDialogProps) {
  const isMobile = useIsMobile();
  const returnFocus = useReturnFocus();
  const asSheet = props.presentation === "sheet" || (props.presentation !== "dialog" && isMobile);
  const typedConfirmation = props.typedConfirmation === true;

  if (asSheet) {
    return (
      <Sheet open={props.open} onOpenChange={props.onOpenChange}>
        <SheetContent className="gap-4.5">
          <ConfirmBody
            typedConfirmation={typedConfirmation}
            confirmLabel={props.confirmLabel}
            onConfirm={props.onConfirm}
            title={<SheetTitle>{props.title}</SheetTitle>}
            description={
              <SheetDescription className="leading-copy">{props.description}</SheetDescription>
            }
            Cancel={SheetAction}
            Confirm={SheetAction}
          />
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <AlertDialog.Root open={props.open} onOpenChange={props.onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={OVERLAY_CLASS} />

        <AlertDialog.Content
          {...returnFocus}
          className="fixed top-1/2 left-1/2 z-50 grid w-11/12 max-w-110 -translate-x-1/2 -translate-y-1/2 justify-items-start gap-4.5 rounded-24 border border-border bg-card p-7 text-card-foreground shadow-dialog outline-hidden data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95"
        >
          <ConfirmBody
            typedConfirmation={typedConfirmation}
            confirmLabel={props.confirmLabel}
            onConfirm={props.onConfirm}
            title={
              <AlertDialog.Title className="text-22 font-extrabold">
                {props.title}
              </AlertDialog.Title>
            }
            description={
              <AlertDialog.Description className="text-14 leading-copy text-muted-foreground">
                {props.description}
              </AlertDialog.Description>
            }
            Cancel={DialogCancel}
            Confirm={DialogAction}
          />
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
