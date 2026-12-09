import { createCn } from "cn/config";

/**
 * Class merging that knows the mockup's size names from src/index.css
 * (text-14, rounded-12, shadow-dialog, ...). Without this it reads an unknown
 * `text-14` as a colour and drops it when a real text colour follows.
 */
export const cn = createCn({
  extend: {
    classGroups: {
      "font-size": [{ text: ["11", "12", "13", "14", "15", "18", "22"] }],
      rounded: [
        {
          rounded: [
            "5",
            "9",
            "10",
            "12",
            "13",
            "14",
            "16",
            "18",
            "22",
            "24",
            "28",
            "pill",
            "card",
            "panel",
          ],
        },
      ],
      "border-w": [{ border: ["thick"] }],
      shadow: [{ shadow: ["dialog", "panel"] }],
      animate: [{ animate: ["skeleton"] }],
    },
  },
});
