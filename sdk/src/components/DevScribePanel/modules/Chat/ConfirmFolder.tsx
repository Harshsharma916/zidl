import { Button, Space, Typography } from "antd";
import type { useWorkspace } from "./hooks/useWorkspace";

/** Asks whether a remembered folder is this app's code before anything edits it. */
export default function ConfirmFolder({ workspace }: { workspace: ReturnType<typeof useWorkspace> }) {
  return (
    <Space orientation="vertical" size={6}>
      <Typography.Text style={{ fontSize: 12 }}>
        {`Is "${workspace.folderName}" the code for this app?`}
      </Typography.Text>
      <Space size={8}>
        <Button size="small" type="primary" onClick={() => workspace.confirm()}>
          Yes, use it
        </Button>
        <Button size="small" onClick={() => void workspace.grant()}>
          Choose another
        </Button>
      </Space>
      {workspace.error && (
        <Typography.Text type="danger" style={{ fontSize: 12 }}>
          {workspace.error}
        </Typography.Text>
      )}
    </Space>
  );
}
