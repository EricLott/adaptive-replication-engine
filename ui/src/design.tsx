import { useEffect, useRef, type ReactNode } from "react";
import {
  createDarkTheme,
  createLightTheme,
  makeStyles,
  tokens,
  mergeClasses,
  Button,
  Tooltip,
  Dialog,
  DialogSurface,
  DialogTitle,
  DialogBody,
  DialogContent,
  DialogActions,
  Spinner,
} from "@fluentui/react-components";
import {
  CheckmarkCircle20Filled,
  Warning20Regular,
  Clock20Regular,
  Dismiss20Regular,
  DataBarHorizontal20Regular,
  Info20Regular,
} from "@fluentui/react-icons";
import { label } from "./api";

const ramp = {
  10: "#03081A",
  20: "#09143A",
  30: "#0E2266",
  40: "#123080",
  50: "#143999",
  60: "#193CAE",
  70: "#1A43C6",
  80: "#2148D6",
  90: "#3B60E4",
  100: "#567BEE",
  110: "#7897F2",
  120: "#96B2F9",
  130: "#B5C9FB",
  140: "#CFDCFD",
  150: "#E3EBFF",
  160: "#F1F5FF",
};
export const light = createLightTheme(ramp);
export const dark = createDarkTheme(ramp);
dark.colorBrandForeground1 = ramp[120];
dark.colorBrandForeground2 = ramp[130];
dark.colorCompoundBrandBackground = ramp[90];
dark.colorBrandForeground2Hover = ramp[140];
dark.colorBrandForeground2Pressed = ramp[120];
dark.colorCompoundBrandForeground1 = ramp[120];
dark.colorCompoundBrandForeground1Hover = ramp[130];
dark.colorCompoundBrandForeground1Pressed = ramp[120];
const useStyles = makeStyles({
  root: {
    display: "flex",
    minHeight: "100dvh",
    backgroundColor: tokens.colorNeutralBackground1,
    color: tokens.colorNeutralForeground1,
  },
  rail: {
    display: "flex",
    flexDirection: "column",
    rowGap: tokens.spacingVerticalS,
    backgroundColor: tokens.colorNeutralBackground2,
    borderRight: "1px solid " + tokens.colorNeutralStroke2,
  },
  status: {
    display: "inline-flex",
    alignItems: "center",
    gap: tokens.spacingHorizontalXS,
    fontWeight: tokens.fontWeightSemibold,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
  },
  quiet: { color: tokens.colorNeutralForeground2 },
  good: { color: tokens.colorPaletteGreenForeground1 },
  warn: { color: tokens.colorPaletteDarkOrangeForeground1 },
  info: { color: tokens.colorBrandForeground1 },
  surface: {
    width: "min(94vw, 550px)",
    maxWidth: "94vw",
    maxHeight: "93dvh",
    borderRadius: tokens.borderRadiusXLarge,
  },
  large: { width: "min(94vw, 780px)" },
});
export { useStyles };
export function Status({ state, text }: { state?: string; text?: string }) {
  const styles = useStyles();
  const ok = state === "matched",
    warn = ["blocked", "different", "review"].includes(state ?? ""),
    test = state === "sensitivity";
  return (
    <span
      className={mergeClasses(
        styles.status,
        ok ? styles.good : warn ? styles.warn : test ? styles.info : styles.quiet,
      )}
    >
      {ok ? (
        <CheckmarkCircle20Filled />
      ) : warn ? (
        <Warning20Regular />
      ) : test ? (
        <DataBarHorizontal20Regular />
      ) : state === "unverified" ? (
        <Info20Regular />
      ) : (
        <Clock20Regular />
      )}
      {text ?? label[state ?? "ready"] ?? state}
    </span>
  );
}
export function Brand() {
  return (
    <div className="brand">
      <img src="adaptive.svg" alt="" />
      Adaptive
    </div>
  );
}
export function IconButton({
  text,
  icon,
  click,
  disabled = false,
}: {
  text: string;
  icon: ReactNode;
  click: () => void;
  disabled?: boolean;
}) {
  return (
    <Tooltip content={text} relationship="label">
      <Button
        appearance="subtle"
        icon={icon as any}
        aria-label={text}
        onClick={click}
        disabled={disabled}
      />
    </Tooltip>
  );
}
export function useReturnFocus() {
  const origin = useRef(document.activeElement);
  useEffect(
    () => () => {
      const node = origin.current;
      requestAnimationFrame(() => {
        if (document.querySelector('[role="dialog"],[role="alertdialog"]')) return;
        if (node instanceof HTMLElement && node.isConnected && node !== document.body) node.focus();
        else
          document
            .querySelector<HTMLElement>(".start-intro button,main[tabindex]")
            ?.focus({ preventScroll: true });
      });
    },
    [],
  );
}

export function Modal({
  title,
  close,
  children,
  actions,
  large = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  actions?: ReactNode;
  large?: boolean;
}) {
  const s = useStyles();
  useReturnFocus();
  return (
    <Dialog
      open
      onOpenChange={(_, d) => {
        if (!d.open) close();
      }}
    >
      <DialogSurface className={mergeClasses(s.surface, large && s.large)}>
        <DialogBody>
          <DialogTitle action={<IconButton text="Close" icon={<Dismiss20Regular />} click={close} />}>
            {title}
          </DialogTitle>
          <DialogContent>
            <div className="stack pad-top">{children}</div>
          </DialogContent>
          {actions && <DialogActions>{actions}</DialogActions>}
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
export function Busy({ message, stop }: { message: string; stop: () => void }) {
  return (
    <Dialog open modalType="alert">
      <DialogSurface className="busy-surface">
        <DialogBody>
          <DialogTitle>{message}</DialogTitle>
          <DialogContent>
            <div className="row pad-top">
              <Spinner size="small" />
              <span role="status">
                Working on this device. The first Python run can take a few seconds.
              </span>
            </div>
          </DialogContent>
          <DialogActions>
            <Button onClick={stop}>Stop</Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
