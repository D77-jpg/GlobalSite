import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { IntakeDrawer } from "./IntakeDrawer";
import { openingSteps } from "./opening";

// S39a: the storefront's opening scene. Shown instead of an empty iframe when
// the site has no generated pages; every state on the ribbon is real data.
const stepLabels = {
  intake: ["准备资料", "Prepare materials"],
  plan: ["确认方案", "Confirm plan"],
  launch: ["检查上线", "Check & launch"],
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
            "导入产品与公司资料，开始搭建独立站",
            "Import your product and company materials to build your site",
          )}
        </h2>
        <p>
          {products > 0
            ? copy(
                `已登记 ${products} 个产品，下一步进入建站向导生成网站方案与样稿。`,
                `${products} products registered. Next: open the Site Guide to generate your plan and design samples.`,
              )
            : copy(
                "支持产品照片、Excel 报价表、画册 PDF 或旧站网址，导入后经你核对即可生成网站。",
                "Upload product photos, a price sheet, PDFs or an existing website URL to prepare confirmed materials.",
              )}
        </p>
        <div className="decision-opening-actions">
          {canEdit ? (
            <button
              type="button"
              className="decision-opening-primary"
              onClick={() => setIntake(true)}
            >
              {copy("上传与导入资料", "Upload & import materials")}
            </button>
          ) : (
            <p role="note">{copy("只读视图；联系管理员录入资料。", "Read-only view; ask an admin to add material.")}</p>
          )}
          {canEdit && products > 0 && (
            <button type="button" onClick={() => navigate(`/sites/${id}?tab=guide`)}>
              {copy("进入建站工作台", "Open site workbench")}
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
