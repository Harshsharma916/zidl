import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Button,
  ConfigProvider,
  Flex,
  Form,
  Image,
  Input,
  Popconfirm,
  Select,
  Tooltip,
  Upload,
} from "antd";
import type { InputRef } from "antd";
import { ArrowUpRight, Camera, ImagePlus, MapPin, Sparkles, Trash2, X } from "lucide-react";
import type { CapturedImage } from "@/capture/global";
import { captureErrorMessage } from "@/capture/errors";
import { createTask, type Task, type Severity } from "@common/session";
import type { ScreenMark } from "@/utils/mark";
import { BUILTIN_LABELS, DEFAULT_LABEL_ID, type Label } from "@common/labels";
import type { TeamMember } from "@/utils/api";
import { memberLabel } from "../Settings";
import { StepList } from "../Recorder";
import SideDrawer from "../../shared/SideDrawer";
import OpenInEditor from "./OpenInEditor";
import SourceMeta from "./SourceMeta";
import { resolveJumpTarget } from "./utils/jumpToPin";
import TaskComments from "./TaskComments";
import { pinFromMark } from "./utils/pinFromMark";
import {
  MAX_IMAGE_BYTES,
  SEVERITIES,
  imageTooLargeMessage,
} from "./utils/taskForm";

// Cycled, so a new label gets a distinguishable colour without asking the
// tester to care about hex at the moment they are filing a task.
const LABEL_PALETTE = [
  "#13c2c2",
  "#faad14",
  "#eb2f96",
  "#2f54eb",
  "#a0d911",
  "#fa541c",
];

// One of a pair of fields sharing a row. `minWidth: 0` is what stops a long
// option (a team's custom label name) from pushing its own column wider than
// half and squeezing the other one.
const FIELD_HALF = { flex: 1, minWidth: 0, marginBottom: 8 };

/**
 * An edit in progress. Held by the panel, not this component, so switching
 * tasks keeps each one's unsaved work — and a reload drops all of it.
 */
export interface TaskDraft {
  title: string;
  description: string;
  severity: Severity;
  label: string;
  assigneeId?: string;
  image?: string;
}

export interface TaskDrawerProps {
  screenMark?: ScreenMark;
  initialTask?: Task;
  route: string;
  /** Distance from the right edge: the width of the panel it sits beside. */
  right: number;
  onSave: (task: Task) => void;
  onCancel: () => void;
  /** The active team's custom labels. Empty when no team is reachable. */
  labels?: Label[];
  /** The active team's members. Empty when no team is reachable. */
  members?: TeamMember[];
  /** Who a new task lands on: "I am", else the team creator. */
  defaultAssigneeId?: string | null;
  /** The self-declared tester, stamped as the reporter on a new task. */
  meId?: string | null;
  onCreateLabel?: (name: string, color: string) => Promise<Label>;
  /**
   * Hidden rather than unmounted while the tester pins an element, so the draft
   * in this component's state survives the round trip.
   */
  open?: boolean;
  /** Deletes the task being edited. Absent for a draft, which has nothing to delete. */
  onDelete?: (id: string) => void;
  onDeleteStep?: (taskId: string, stepId: string) => void;
  onJumpToPin?: (task: Task) => void;
  /** This task's unsaved edit, if it was left open earlier in the session. */
  draft?: TaskDraft;
  onDraftChange?: (draft: TaskDraft) => void;
  /** Arms the pin tool. Absent when pinning is unavailable. */
  onPinElement?: () => void;
  /** Whether the task being edited already has a pin. */
  pinned?: boolean;
  /**
   * Posts one comment on the task being edited. Writes straight through rather
   * than waiting for Save, so cancelling the form never discards it.
   */
  onAddComment?: (text: string) => Promise<void>;
  /** Opens this task in the AI chat. */
  onAskAi?: (task: Task) => void;
  /** Drag-captures a region of the page; null when the reader cancels. */
  onScreenshot?: () => Promise<CapturedImage | null>;
  /** A screenshot taken from the toolbar while this drawer was open. */
  incomingImage?: { dataUrl: string; id: number };
  /** This task's pin sits under the panel or this drawer. */
  pinCovered?: boolean;
  /** Steps the panel aside so the covered pin can be seen. */
  onShowPin?: () => void;
}

/**
 * One task, open beside the panel: every field editable, saved on demand. The
 * same drawer files a new task, so filing and editing never drift apart.
 */
export default function TaskDrawer({
  screenMark,
  initialTask,
  route,
  right,
  onSave,
  onCancel,
  labels = [],
  members = [],
  defaultAssigneeId,
  meId,
  onCreateLabel,
  open = true,
  onPinElement,
  pinned,
  onAddComment,
  onDelete,
  onDeleteStep,
  onJumpToPin,
  onAskAi,
  draft,
  onDraftChange,
  onScreenshot,
  incomingImage,
  pinCovered = false,
  onShowPin,
}: TaskDrawerProps) {
  const [title, setTitle] = useState(
    draft?.title ??
      initialTask?.title ??
      (screenMark?.componentName ? `Fix ${screenMark.componentName}` : ""),
  );
  const [description, setDescription] = useState(
    draft?.description ?? initialTask?.description ?? "",
  );
  const [severity, setSeverity] = useState<Severity>(
    draft?.severity ?? initialTask?.severity ?? "med",
  );
  const [image, setImage] = useState<string | undefined>(
    draft ? draft.image : initialTask?.image,
  );
  const [imageError, setImageError] = useState<string | null>(null);
  const [label, setLabel] = useState<string>(
    draft?.label ?? initialTask?.label ?? DEFAULT_LABEL_ID,
  );
  const [assigneeId, setAssigneeId] = useState<string | undefined>(
    draft
      ? draft.assigneeId
      : (initialTask?.assigneeId ?? defaultAssigneeId ?? undefined),
  );
  const [creatingLabel, setCreatingLabel] = useState(false);
  const [newLabelName, setNewLabelName] = useState("");
  const [labelError, setLabelError] = useState<string | null>(null);
  const [labelBusy, setLabelBusy] = useState(false);
  const titleRef = useRef<InputRef>(null);

  // Focused, but without the scroll `autoFocus` brings with it: on a short
  // window that scrolled the field into view and took the pin button off the
  // top of the form with it. The modal opens where it reads, at the top.
  // Keyed on `open` because the body is not mounted while the modal is hidden
  // for a pin round trip, so a mount-only effect would find no input.
  useEffect(() => {
    if (open) titleRef.current?.focus({ preventScroll: true, cursor: "end" });
  }, [open]);

  useEffect(() => {
    if (!incomingImage) return;
    setImageError(null);
    setImage(incomingImage.dataUrl);
  }, [incomingImage]);

  const takeScreenshot = async () => {
    if (!onScreenshot) return;
    try {
      const shot = await onScreenshot();
      if (!shot) return;
      setImageError(null);
      setImage(shot.dataUrl);
    } catch (e) {
      setImageError(captureErrorMessage(e));
    }
  };

  const handleFile = (file: File) => {
    if (file.size > MAX_IMAGE_BYTES) {
      // Rejected here rather than at publish: the upload would otherwise look
      // like it worked and fail much later with an opaque 413.
      setImageError(imageTooLargeMessage(file.size));
      return;
    }
    setImageError(null);
    const reader = new FileReader();
    reader.onload = () => setImage(reader.result as string);
    reader.readAsDataURL(file);
  };

  const submitLabel = async () => {
    if (!onCreateLabel || !newLabelName.trim()) return;
    setLabelError(null);
    setLabelBusy(true);
    try {
      const color = LABEL_PALETTE[labels.length % LABEL_PALETTE.length];
      const created = await onCreateLabel(newLabelName.trim(), color);
      setLabel(created.id);
      setNewLabelName("");
      setCreatingLabel(false);
    } catch {
      // The typed name is the work — it stays put.
      setLabelError("Could not create that label. It may already exist.");
    } finally {
      setLabelBusy(false);
    }
  };

  const labelOptions = [...BUILTIN_LABELS, ...labels].map((l) => ({
    value: l.id,
    title: l.name,
    label: (
      <Flex align="center" gap={8}>
        <span
          style={{
            width: 8,
            height: 8,
            borderRadius: "50%",
            background: l.color,
            display: "inline-block",
          }}
        />
        {l.name}
      </Flex>
    ),
  }));

  const options = onCreateLabel
    ? [
        ...labelOptions,
        { value: "__new__", title: "Create label…", label: "Create label…" },
      ]
    : labelOptions;

  const handleSave = () => {
    const assignee = members.find((m) => m.id === assigneeId);
    const assigneeName = assignee ? memberLabel(assignee) : undefined;

    if (initialTask) {
      onSave({
        ...initialTask,
        title,
        description,
        severity,
        label,
        assigneeId,
        assigneeName: assignee
          ? memberLabel(assignee)
          : assigneeId
            ? initialTask.assigneeName
            : undefined,
        image,
        ...(screenMark ? { pin: pinFromMark(screenMark), route } : {}),
        updatedAt: Date.now(),
      });
      return;
    }
    const task = createTask({ route, title, description, severity });
    task.label = label;
    if (assigneeId) {
      task.assigneeId = assigneeId;
      task.assigneeName = assigneeName;
    }
    if (meId) task.reporterId = meId;
    if (screenMark) task.pin = pinFromMark(screenMark);
    if (image) task.image = image;
    onSave(task);
  };

  // What Save would write, against what the drawer opened with: an unsaved edit
  // must not vanish silently when the drawer is closed.
  const dirty = useMemo(() => {
    if (!initialTask) return Boolean(title || description || image);
    return (
      title !== (initialTask.title ?? "") ||
      description !== (initialTask.description ?? "") ||
      severity !== initialTask.severity ||
      label !== (initialTask.label ?? DEFAULT_LABEL_ID) ||
      assigneeId !== initialTask.assigneeId ||
      image !== initialTask.image ||
      Boolean(screenMark)
    );
  }, [
    initialTask,
    title,
    description,
    severity,
    label,
    assigneeId,
    image,
    screenMark,
  ]);

  // Reported up so the panel can hand it back when this task is reopened;
  // cleared there on save, and never written to storage. The callback is read
  // through a ref: it is rebuilt on every render of the panel, and depending on
  // it here would report a draft on every render rather than on every edit.
  const draftRef = useRef(onDraftChange);
  draftRef.current = onDraftChange;
  useEffect(() => {
    draftRef.current?.({
      title,
      description,
      severity,
      label,
      assigneeId,
      image,
    });
  }, [title, description, severity, label, assigneeId, image]);

  const jump =
    onJumpToPin && initialTask ? resolveJumpTarget(initialTask) : null;

  // Where this task points, for display. A fresh mark wins (it is the re-pin
  // in progress), but the pin already stored on the task is the fallback —
  // without it, opening a pinned task from Edit showed no source at all, since
  // the edit path carries no mark until you re-pin.
  const source = screenMark ?? initialTask?.pin;

  if (!open) return null;

  const save = (
    <Button type="primary" size="small" onClick={handleSave}>
      Save
    </Button>
  );

  return (
    <SideDrawer
      title={initialTask ? "Task" : "New task"}
      right={right}
      closeLabel="Close task"
      onClose={onCancel}
      actions={save}
      closeButton={
        // Closing is what discards the edit, so it asks first — everywhere else
        // the draft is kept, including while another task is open.
        dirty ? (
          <Popconfirm
            title="Discard unsaved changes?"
            okText="Discard"
            cancelText="Keep editing"
            okButtonProps={{ danger: true }}
            onConfirm={onCancel}
          >
            <Button type="text" size="small" aria-label="Close task">
              <X size={15} />
            </Button>
          </Popconfirm>
        ) : (
          // Supplying a closeButton replaces SideDrawer's default, which is
          // what carried onClick={onClose} — so this branch has to close it.
          <Button type="text" size="small" aria-label="Close task" onClick={onCancel}>
            <X size={15} />
          </Button>
        )
      }
    >
      <Flex vertical gap="middle">
        {pinCovered && onShowPin && (
          <Alert
            showIcon
            icon={<MapPin size={14} color="var(--primary)" />}
            title="Pin is behind the panel"
            style={{
              background: "color-mix(in srgb, var(--primary) 10%, var(--bg-surface))",
              borderColor: "color-mix(in srgb, var(--primary) 30%, var(--bg-surface))",
            }}
            action={
              // The panel's antd primary is grey; this one action is brand purple.
              <ConfigProvider theme={{ token: { colorPrimary: "#6965db", colorPrimaryHover: "#7b78e0" } }}>
                <Button size="small" type="primary" onClick={onShowPin}>
                  Show
                </Button>
              </ConfigProvider>
            }
            data-testid="zidl-drawer-pin-covered"
          />
        )}
        {onPinElement && (
          <Button
            type="primary"
            size="small"
            icon={<MapPin size={14} />}
            onClick={onPinElement}
            style={{ alignSelf: "flex-start" }}
          >
            {pinned ? "Re-pin element" : "Pin element"}
          </Button>
        )}
        <SourceMeta
          file={source?.detectedFile}
          line={source?.detectedLine}
          componentName={source?.componentName ?? undefined}
          route={route}
        />

        <Form layout="vertical" size="middle" component="div">
          <Form.Item label="Title" style={{ marginBottom: 8 }}>
            <Input
              ref={titleRef}
              placeholder="Short summary of the task"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </Form.Item>

          {/* Two short dropdowns that would each waste a full row on their
              own. `align="flex-start"` keeps Severity at the top when the
              inline create-label panel below expands the Label column. */}
          <Flex gap="middle" align="flex-start">
            <Form.Item label="Label" style={FIELD_HALF}>
              <Select
                aria-label="Label"
                value={label}
                onChange={(v) =>
                  v === "__new__" ? setCreatingLabel(true) : setLabel(v)
                }
                options={options}
              />
              {creatingLabel && (
                <Flex vertical gap={8} style={{ marginTop: 8 }}>
                  <Input
                    autoFocus
                    placeholder="Label name"
                    value={newLabelName}
                    onChange={(e) => setNewLabelName(e.target.value)}
                    onPressEnter={submitLabel}
                  />
                  <Flex gap={8}>
                    <Button
                      type="primary"
                      size="small"
                      loading={labelBusy}
                      disabled={!newLabelName.trim()}
                      onClick={submitLabel}
                    >
                      Create label
                    </Button>
                    <Button
                      size="small"
                      onClick={() => {
                        setCreatingLabel(false);
                        setLabelError(null);
                      }}
                    >
                      Cancel
                    </Button>
                  </Flex>
                  {labelError && (
                    <Alert type="error" showIcon message={labelError} />
                  )}
                </Flex>
              )}
            </Form.Item>

            <Form.Item label="Severity" style={FIELD_HALF}>
              <Select
                aria-label="Severity"
                value={severity}
                onChange={setSeverity}
                options={SEVERITIES}
              />
            </Form.Item>
          </Flex>

          {/* Hidden, not empty, with no team: an empty dropdown reads as
              "nobody to assign to", which is not what happened. */}
          {members.length > 0 && (
            <Form.Item label="Assign to" style={{ marginBottom: 8 }}>
              <Select
                aria-label="Assign to"
                allowClear
                value={assigneeId}
                onChange={(v) => setAssigneeId(v)}
                placeholder="Unassigned"
                options={members.map((m) => ({
                  value: m.id,
                  label: memberLabel(m),
                  title: memberLabel(m),
                }))}
              />
            </Form.Item>
          )}

          <Form.Item label="Description" style={{ marginBottom: 8 }}>
            <Input.TextArea
              rows={3}
              placeholder="What's wrong / steps to reproduce…"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </Form.Item>

          <Form.Item label="Screenshot" style={{ marginBottom: 0 }}>
            {image ? (
              <Flex gap={8} align="center">
                <Image
                  src={image}
                  alt="Attached screenshot"
                  style={{ maxHeight: 72, borderRadius: 8 }}
                />
                <Button
                  size="small"
                  icon={<X size={14} />}
                  onClick={() => setImage(undefined)}
                >
                  Remove
                </Button>
              </Flex>
            ) : (
              <Flex gap={8} wrap>
                {onScreenshot && (
                  <Button
                    icon={<Camera size={15} />}
                    onClick={() => void takeScreenshot()}
                  >
                    Screenshot
                  </Button>
                )}
                <Upload
                  accept="image/*"
                  showUploadList={false}
                  beforeUpload={(file) => {
                    handleFile(file);
                    return false;
                  }}
                >
                  <Button icon={<ImagePlus size={15} />}>Attach image</Button>
                </Upload>
              </Flex>
            )}
            {imageError && (
              <Alert
                type="error"
                showIcon
                title={imageError}
                style={{ marginTop: 8 }}
              />
            )}
          </Form.Item>

          {/* Edit only: an unsaved task has nothing to hang a thread on. */}
          {initialTask && onAddComment && (
            <Form.Item label="Comments" style={{ margin: "12px 0 0" }}>
              <TaskComments
                comments={initialTask.comments ?? []}
                onSend={onAddComment}
              />
            </Form.Item>
          )}
        </Form>

        {initialTask?.steps && initialTask.steps.length > 0 && (
          <StepList
            steps={initialTask.steps}
            onDelete={
              onDeleteStep
                ? (stepId) => onDeleteStep(initialTask.id, stepId)
                : undefined
            }
          />
        )}

        {(jump || initialTask?.pin?.detectedFile) && (
          <Flex align="center" gap={8} wrap>
            {initialTask?.pin?.detectedFile && (
              <OpenInEditor
                file={initialTask.pin.detectedFile}
                line={initialTask.pin.detectedLine}
                column={initialTask.pin.columnNumber}
              />
            )}
            {jump && initialTask && (
              <Tooltip
                title={
                  jump.precision === "exact"
                    ? "Open the page this was pinned on and highlight the pin"
                    : "Opens the page, but not the exact record — this pin predates url capture"
                }
              >
                <Button
                  type="text"
                  size="small"
                  icon={<ArrowUpRight size={14} />}
                  iconPlacement="end"
                  style={{ fontSize: 12 }}
                  onClick={() => onJumpToPin?.(initialTask)}
                >
                  {jump.precision === "exact" ? "Jump to pin" : "Open page"}
                </Button>
              </Tooltip>
            )}
          </Flex>
        )}

        {initialTask && onAskAi && (
          <Button
            size="small"
            icon={<Sparkles size={14} />}
            style={{ alignSelf: "flex-start" }}
            onClick={() => onAskAi(initialTask)}
          >
            Ask AI
          </Button>
        )}

        {initialTask && onDelete && (
          <Popconfirm
            title="Delete this task?"
            okText="Delete"
            cancelText="Cancel"
            okButtonProps={{ danger: true }}
            onConfirm={() => onDelete(initialTask.id)}
          >
            <Button
              danger
              size="small"
              icon={<Trash2 size={14} />}
              style={{ alignSelf: "flex-start" }}
            >
              Delete task
            </Button>
          </Popconfirm>
        )}
      </Flex>
    </SideDrawer>
  );
}
