import { createCn } from "cn/config";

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
