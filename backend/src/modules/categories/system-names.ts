import { normalizeText } from "../../shared/text/normalize.js";

// The names the app shows for the built-in categories, in both of its languages. A test keeps them
// the same as the frontend translations.
export const SYSTEM_CATEGORY_NAMES: Readonly<Record<string, readonly string[]>> = {
  groceries: ["Groceries", "Продукти"],
  restaurants: ["Restaurants and cafés", "Ресторани та кафе"],
  transport: ["Transport", "Транспорт"],
  housing: ["Housing", "Житло"],
  utilities: ["Utilities", "Комунальні послуги"],
  communication: ["Phone and internet", "Зв’язок та інтернет"],
  health: ["Health", "Здоров’я"],
  personal_care: ["Personal care", "Догляд за собою"],
  clothing: ["Clothing", "Одяг"],
  shopping: ["Shopping", "Покупки"],
  entertainment: ["Entertainment", "Розваги"],
  subscriptions: ["Subscriptions", "Підписки"],
  travel: ["Travel", "Подорожі"],
  education: ["Education", "Освіта"],
  gifts_donations: ["Gifts and donations", "Подарунки та благодійність"],
  fees_taxes: ["Fees and taxes", "Комісії та податки"],
  other_expense: ["Other expenses", "Інші витрати"],
  salary: ["Salary", "Зарплата"],
  business: ["Business", "Бізнес"],
  interest: ["Interest", "Відсотки"],
  gifts_received: ["Gifts received", "Отримані подарунки"],
  other_income: ["Other income", "Інші доходи"],
};

// A keyboard types another apostrophe than the translation has.
const comparable = (name: string) => normalizeText(name).replace(/['’ʼ]/g, "'");

export function isSystemCategoryName(slugs: readonly string[], name: string): boolean {
  const wanted = comparable(name);

  return slugs.some((slug) =>
    SYSTEM_CATEGORY_NAMES[slug]?.some((own) => comparable(own) === wanted),
  );
}
