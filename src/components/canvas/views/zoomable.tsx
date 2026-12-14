import { Plus as PlusIcon, Minus as MinusIcon } from "lucide-react";
import { ButtonGroup } from "@/components/ui/buttons-group";
import { Button } from "@/components/ui/button";
import CustomTooltip from "@/components/ui/tooltip";

const ZoomHandler = ({
  zoomIn,
  zoomOut,
  resetZoom,
}: {
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
}) => (
  <div className="absolute top-4 right-4 lg:left-1/2 lg:right-auto lg:-translate-x-1/2">
    <ButtonGroup>
      <CustomTooltip content="Zoom Out">
        <Button variant="outline" size="icon" onClick={zoomOut}>
          <MinusIcon />
        </Button>
      </CustomTooltip>
      <CustomTooltip content="Zoom In">
        <Button variant="outline" size="icon" onClick={zoomIn}>
          <PlusIcon />
        </Button>
      </CustomTooltip>
      <CustomTooltip content="Fit canvas">
        <Button variant="outline" onClick={resetZoom}>
          Fit
        </Button>
      </CustomTooltip>
    </ButtonGroup>
  </div>
);

export default ZoomHandler;
