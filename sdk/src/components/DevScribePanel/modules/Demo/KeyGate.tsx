import { Button, Spin } from "antd";
import { Alert } from "@/components/ui/Alert";
import styles from "./KeyGate.module.css";

export const SIGNUP_URL = "https://www.zidl.io/signup";

function SignupButton() {
  return (
    <Button type="primary" size="small" href={SIGNUP_URL} target="_blank" rel="noreferrer">
      Sign up
    </Button>
  );
}

/** Stands in for the chat until the server has answered for the key. */
export function CheckingKey() {
  return (
    <div className={styles.checking} data-testid="zidl-chat-checking">
      <Spin size="small" aria-label="Checking your Zidl key" />
    </div>
  );
}

/** The closeable notice for a key the server rejected. */
export function WrongKeyNotice({ onClose }: { onClose: () => void }) {
  return (
    <Alert
      tone="warning"
      onClose={onClose}
      data-testid="zidl-wrong-key"
      title="You have added the wrong Zidl key"
      description="This page is in local mode, saved in this browser only. Sign up to get your key."
      actions={<SignupButton />}
    />
  );
}

/** Over the task, comment and note lists in local mode: they live in this browser only. */
export function DemoSyncNotice({
  signup,
  onClose,
}: {
  /** False in a build with no Zidl server, where a key would do nothing. */
  signup: boolean;
  onClose: () => void;
}) {
  return (
    <Alert
      tone="info"
      onClose={onClose}
      data-testid="zidl-demo-sync"
      style={{ marginBottom: 10 }}
      title="Saved in this browser only"
      description={signup ? "Sign up to sync with your team and use several projects." : undefined}
      actions={signup ? <SignupButton /> : undefined}
    />
  );
}
