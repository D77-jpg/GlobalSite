import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { IntakeDrawer } from "./IntakeDrawer";
import { openingSteps } from "./opening";

// S39a: the storefront's opening scene. Shown instead of an empty iframe when
// the site has no generated pages; every state on the ribbon is real data.
const stepLabels = {
  intake: ["交底料", "Share what you have"],
  plan: ["出方案", "Get the first draft"],
  launch: ["拍板上线", "Approve & launch"],
};

export function OpeningScene({
  id,
  zh,
  canEdit,
  siteName,
  products,
  pages,
  onIntakeDone,
}: {
  id: string;
  zh: boolean;
  canEdit: boolean;
  siteName?: string;
  products: number;
  pages: number;
  onIntakeDone: () => void;
}) {
  const navigate = useNavigate();
  const [intake, setIntake] = useState(false);
  const steps = openingSteps({ products, pages });
  const copy = (cn: string, en: string) => (zh ? cn : en);
  return (
    <div className="decision-opening">
      <section className="decision-opening-card">
        <h2>
          {copy(
            "把产品资料交进来，我来搭你的英文官网",
            "Hand over your product material; I'll build your English site",
          )}
        </h2>
        <p>
          {products > 0
            ? copy(
                `已登记 ${products} 个产品。下一步我按资料出整站方案。`,
                `${products} products registered. Next: the full-site draft.`,
              )
            : copy(
                "照片、Excel 报价单、产品 PDF、旧网址都行——丢进来，我整理成可确认的产品与资料。",
                "Photos, a price sheet, product PDFs or your old site — drop them in and I'll organize them into products and facts you can confirm.",
              )}
        </p>
        <div className="decision-opening-actions">
          {canEdit ? (
            <button
              type="button"
              className="decision-opening-primary"
              onClick={() => setIntake(true)}
            >
              {copy("开始交底料", "Start intake")}
            </button>
          ) : (
            <p role="note">{copy("只读视图；联系管理员录入资料。", "Read-only view; ask an admin to add material.")}</p>
          )}
          {canEdit && products > 0 && (
            <button type="button" onClick={() => navigate(`/sites/${id}`)}>
              {copy("去出方案", "Plan the site")}
            </button>
          )}
        </div>
      </section>
      <ol className="decision-opening-ribbon" aria-label={copy("建站进度", "Launch progress")}>
        {steps.map((step, index) => (
          <li
            key={step.key}
            data-state={step.state}
            aria-current={step.state === "active" ? "step" : undefined}
          >
            <span className="decision-opening-index">{index + 1}</span>
            <span>{copy(stepLabels[step.key][0], stepLabels[step.key][1])}</span>
          </li>
        ))}
      </ol>
      <nav className="decision-opening-links" aria-label={copy("画布导航", "Canvas navigation")}>
        <Link to={`/sites/${id}`}>{copy("资料与设置", "Library & settings")}</Link>
        <Link to="/sites">{copy("全部项目", "All sites")}</Link>
      </nav>
      <IntakeDrawer
        zh={zh}
        open={intake}
        onClose={() => setIntake(false)}
        onDone={onIntakeDone}
      />
      <span className="decision-sr">{siteName}</span>
    </div>
  );
}
