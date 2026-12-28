// Grow › Crop planner (#/grow/planner, and #/grow/planner/<zone code> from Farm view). The page itself is console/js/planner/.
import { renderPlanner } from './planner/index.js';
export { boardRange } from './planner/index.js';
export const renderCrops = (container, farm, ctx) => renderPlanner(container, farm, ctx?.arg || '');
