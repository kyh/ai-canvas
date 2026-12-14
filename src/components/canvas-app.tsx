"use client";

import Canvas from "@/components/canvas";
import { ThemeProvider } from "@/components/theme-provider";
import { TooltipProvider } from "@/components/ui/tooltip";

export const CanvasApp = () => (
  <ThemeProvider>
    <TooltipProvider>
      <Canvas />
    </TooltipProvider>
  </ThemeProvider>
);
