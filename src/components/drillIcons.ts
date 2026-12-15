import { ArrowDownRight, Box, PenTool, Workflow } from 'lucide-react';

export function drillIcon(kind?: string) {
  switch (kind) {
    case 'diagram': return Workflow;
    case 'scene': return Box;
    case 'sketch': return PenTool;
    default: return ArrowDownRight;
  }
}
