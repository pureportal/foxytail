import type { AmbientPanel } from "@foxytail/features";
import { NumberInput } from "./NumberInput";

const panelLimit = 256;

export function PanelFields({
  panel,
  change,
}: {
  panel: AmbientPanel;
  change: (panel: AmbientPanel) => void;
}) {
  return (
    <>
      <div className="strip-more">
        <NumberInput
          label="Columns"
          value={panel.columns}
          minimum={1}
          maximum={panelLimit}
          change={(columns) => change({ ...panel, columns })}
        />
        <NumberInput
          label="Rows"
          value={panel.rows}
          minimum={1}
          maximum={panelLimit}
          change={(rows) => change({ ...panel, rows })}
        />
      </div>
      <label>
        <input
          type="checkbox"
          checked={panel.zigzag}
          onChange={(event) => change({ ...panel, zigzag: event.target.checked })}
        />
        Zigzag rows
      </label>
      <label>
        <input
          type="checkbox"
          checked={panel.reversed}
          onChange={(event) => change({ ...panel, reversed: event.target.checked })}
        />
        Starts at the bottom right
      </label>
    </>
  );
}
