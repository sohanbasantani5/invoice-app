// Animation engine for the m.* components. Loaded after the page is interactive (LazyMotion), not in the first bundle.
// domMax (not domAnimation) because the sliding sidebar rail and settings pill use shared-layout animation (layoutId).
import { domMax } from "motion/react";

export default domMax;
