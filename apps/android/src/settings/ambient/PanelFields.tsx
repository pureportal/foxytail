import type { AmbientPanel } from "@foxytail/features";
import { Check } from "../../controls";
import { Stepper } from "../../Stepper";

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
      <Stepper
        label="Columns"
        value={panel.columns}
        minimum={1}
        maximum={panelLimit}
        change={(columns) => change({ ...panel, columns })}
      />
      <Stepper
        label="Rows"
        value={panel.rows}
        minimum={1}
        maximum={panelLimit}
        change={(rows) => change({ ...panel, rows })}
      />
      <Check
        label="Zigzag rows"
        value={panel.zigzag}
        change={(zigzag) => change({ ...panel, zigzag })}
      />
      <Check
        label="Starts at the bottom right"
        value={panel.reversed}
        change={(reversed) => change({ ...panel, reversed })}
      />
    </>
  );
}
