import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  Type,
  Palette,
  Stamp,
  QrCode as QrCodeIcon,
  Upload,
  Bold as BoldIcon,
  Italic as ItalicIcon,
  FileText,
  CheckCircle2,
  Minimize,
  Maximize,
  Layout as LayoutIcon,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  User,
  Grid3X3,
  Image as ImageIcon,
  ChevronLeft,
  ChevronRight,
  Download,
  Archive,
  Loader2,
  ArrowLeft,
  ZoomIn,
  ZoomOut,
  Zap,
  CheckCircle,
} from "lucide-react";

// --- NPM 套件引入 ---
import { domToPng } from "modern-screenshot";
import { getFontCssText } from "../../utils/fontEmbedCSS";
import mammoth from "mammoth";
import JSZip from "jszip";
import { saveAs } from "file-saver";
import QRCode from "qrcode";

// 引入共用模組
import Layout from "../../components/common/Layout";
import PreviewCanvas from "../../components/common/PreviewCanvas";
import useDownloadImage from "../../hooks/useDownloadImage";
import useWatermarkCore from "../../hooks/useWatermarkCore";

// 引入設定檔與渲染器
import {
  CONTAINER_WIDTH,
  LAYOUT_CONFIG,
  SITE_LAYOUT_OVERRIDES,
  THEMES,
  QR_COLORS,
  FONT_STYLES,
  DEFAULT_INSTRUCTION,
  DEFAULT_WATERMARK_TEXT,
} from "./config";
import { WatermarkCard } from "./WatermarkRenderers";

// 引入拆分的 Panel 組件
import ContentPanel from "./components/ContentPanel";
import StylePanel from "./components/StylePanel";
import WatermarkPanel from "./components/WatermarkPanel";

// Global Styles (包含丸子圓體定義)
// 雖然不再手動注入給下載器，但預覽時仍需此樣式
const GlobalStyles = () => (
  <style>{`
    /* Google Fonts（JetBrains Mono 是網站風主題的標籤字） */
    @import url('https://fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@400;500;700&family=Noto+Serif+TC:wght@400;500;700&family=JetBrains+Mono:wght@400;700&display=swap');

    /* 自定義 Web Font: 丸子工坊 (繁體圓體) */
    @font-face {
      font-family: 'MarukoGothicCJKtc-Regular';
      src: url('${process.env.PUBLIC_URL}/fonts/MarukoGothicCJKtc-Regular.woff2') format('woff2');
      font-display: swap;
    }

    .custom-scrollbar::-webkit-scrollbar { width: 8px; height: 8px; }
    .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
    .custom-scrollbar::-webkit-scrollbar-thumb { background-color: rgba(156, 163, 175, 0.5); border-radius: 4px; }
    .custom-scrollbar::-webkit-scrollbar-thumb:hover { background-color: rgba(107, 114, 128, 0.8); }
  `}</style>
);

const WatermarkGenerator = ({ globalAuthor, onBack }) => {
  // --- 狀態管理 ---
  const [text, setText] = useState(DEFAULT_INSTRUCTION);
  const [title, setTitle] = useState("未命名篇章");
  const [author, setAuthor] = useState(globalAuthor || "@你的筆名");

  const [theme, setTheme] = useState("light");
  const [fontFamily, setFontFamily] = useState("rounded");
  const [fontSize, setFontSize] = useState(21);
  const [lineHeight, setLineHeight] = useState(1.7);
  const [textAlign, setTextAlign] = useState("justify");

  const [aspectRatio, setAspectRatio] = useState("9/16");
  const [currentPage, setCurrentPage] = useState(0);
  const [keepSentences, setKeepSentences] = useState(true);
  const [autoIndent, setAutoIndent] = useState(false);

  const [watermarkType, setWatermarkType] = useState("grid");
  const [watermarkOpacity, setWatermarkOpacity] = useState(0.15);
  const [watermarkText, setWatermarkText] = useState(DEFAULT_WATERMARK_TEXT);

  const [showQrCode, setShowQrCode] = useState(false);
  const [qrCodeContent, setQrCodeContent] = useState(
    "https://instagram.com/your_account"
  );
  const [qrCodeLabel, setQrCodeLabel] = useState("掃描閱讀全文");
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState("");

  const previewRef = useRef(null);
  const textAreaRef = useRef(null);
  const exportContainerRef = useRef(null);

  const [isZipping, setIsZipping] = useState(false);
  const [activeTab, setActiveTab] = useState("content");
  // 移除 fontLoadStatus 相關狀態

  // 1. 使用 Hook 處理下載
  const { isGenerating, downloadImage } = useDownloadImage();

  // 2. 計算容器高度
  const [containerHeight, setContainerHeight] = useState(600 * (16 / 9));

  useEffect(() => {
    let height;
    if (aspectRatio === "9/16") height = Math.floor(CONTAINER_WIDTH * (16 / 9));
    else if (aspectRatio === "3/4")
      height = Math.floor(CONTAINER_WIDTH * (4 / 3));
    else if (aspectRatio === "4/5")
      height = Math.floor(CONTAINER_WIDTH * (5 / 4));
    else height = CONTAINER_WIDTH;
    setContainerHeight(height);
  }, [aspectRatio]);

  // 3. 核心排版邏輯
  // 網站風主題鎖定：黑體內文、21px、行距 1.6、上下留白對稱、--- 渲染成 ///。
  // 鎖定只在取用時生效，狀態值本身不改，切回其他主題時原設定還在。
  const isSiteTheme = theme === "site";
  const effFontFamily = isSiteTheme ? "sans" : fontFamily;
  const effFontSize = isSiteTheme ? 21 : fontSize;
  const effLineHeight = isSiteTheme ? 1.6 : lineHeight;
  const baseLayout = LAYOUT_CONFIG[aspectRatio];
  // useMemo：layoutConfig 進 useWatermarkCore 的 deps，參照必須穩定，否則會無限重算
  // 網站風 v19：非 9:16 比例套用 SITE_LAYOUT_OVERRIDES（刊頭加高、頁尾瘦身），bodyRatio 由兩者算出；
  // 其他主題與 9:16 走 baseLayout 原樣。
  const layoutConfig = useMemo(() => {
    if (!isSiteTheme) return baseLayout;
    const o = SITE_LAYOUT_OVERRIDES[aspectRatio];
    if (!o) return { ...baseLayout, paddingBottom: Math.floor(baseLayout.paddingV / 2) };
    return {
      ...baseLayout,
      headerRatio: o.headerRatio,
      footerRatio: o.footerRatio,
      bodyRatio: 1 - o.headerRatio - o.footerRatio,
      paddingBottom: Math.floor(baseLayout.paddingV / 2),
    };
  }, [baseLayout, isSiteTheme, aspectRatio]);
  const { pages, isCalculating } = useWatermarkCore({
    text,
    containerWidth: CONTAINER_WIDTH,
    containerHeight,
    layoutConfig,
    fontConfig: {
      fontFamily: FONT_STYLES[effFontFamily].fontFamily,
      fontSize: effFontSize,
      lineHeight: effLineHeight,
      textAlign,
      keepSentences,
      autoIndent,
    },
    dividerStyle: isSiteTheme ? "slashes" : "line",
  });

  useEffect(() => {
    if (currentPage >= pages.length) {
      setCurrentPage(Math.max(0, pages.length - 1));
    }
  }, [pages.length, currentPage]);

  const insertFormat = (tag) => {
    const textarea = textAreaRef.current;
    if (!textarea) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const scrollTop = textarea.scrollTop;
    const selectedText = text.substring(start, end);
    const before = text.substring(0, start);
    const after = text.substring(end);
    
    let newText;
    let cursorOffset;
    let selectionOffset;

    if (tag === "hr") {
      const hrText = "\n---\n";
      newText = `${before}${hrText}${after}`;
      cursorOffset = hrText.length;
      selectionOffset = hrText.length;
    } else {
      newText = `${before}<${tag}>${selectedText}</${tag}>${after}`;
      cursorOffset = tag.length + 2;
      selectionOffset = tag.length + 2;
    }

    setText(newText);
    setTimeout(() => {
      if (textAreaRef.current) {
        textAreaRef.current.focus();
        if (tag === "hr") {
          textAreaRef.current.setSelectionRange(
            start + cursorOffset,
            start + cursorOffset
          );
        } else {
          textAreaRef.current.setSelectionRange(
            start + cursorOffset,
            end + selectionOffset
          );
        }
        textAreaRef.current.scrollTop = scrollTop;
      }
    }, 0);
  };

  useEffect(() => {
    if (showQrCode && qrCodeContent) {
      const darkColor = QR_COLORS[theme] || "#000000";
      QRCode.toDataURL(qrCodeContent, {
        margin: 0,
        width: 100,
        color: { dark: darkColor, light: "#00000000" },
      })
        .then((url) => setQrCodeDataUrl(url))
        .catch((err) => console.error("QR Code generation failed", err));
    }
  }, [showQrCode, qrCodeContent, theme]);

  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const fileName = file.name.toLowerCase();
    if (fileName.endsWith(".txt")) {
      const reader = new FileReader();
      reader.onload = (e) => {
        const content = e.target.result
          .replace(/\r\n/g, "\n")
          .replace(/\r/g, "\n");
        setText(content);
        setCurrentPage(0);
      };
      reader.readAsText(file);
    } else if (fileName.endsWith(".docx")) {
      if (!mammoth) {
        alert("Word 解析組件尚未載入，請稍後再試。");
        return;
      }
      const reader = new FileReader();
      reader.onload = (e) => {
        const arrayBuffer = e.target.result;
        mammoth
          .extractRawText({ arrayBuffer: arrayBuffer })
          .then((result) => {
            const content = result.value
              .replace(/\r\n/g, "\n")
              .replace(/\r/g, "\n");
            setText(content);
            setCurrentPage(0);
          })
          .catch((err) => {
            console.error(err);
            alert("讀取 Word 檔案失敗，請確認檔案未損毀。");
          });
      };
      reader.readAsArrayBuffer(file);
    } else {
      alert("目前僅支援 .txt 與 .docx 檔案格式。");
    }
  };

  // 下載單頁 (清理版)
  const onDownloadClick = () => {
    downloadImage(
      previewRef,
      `${title || "novel"}_p${currentPage + 1}.png`,
      {
        pixelRatio: 2, quality: 0.95, // 優化：輕微降低品質換取更快速度
        backgroundColor: THEMES[theme].bg === "bg-white" ? "#ffffff" : null,
        fontCssText: getFontCssText(isSiteTheme ? "site" : fontFamily), // 網站風主題需同時內嵌三個字族
        // modern-screenshot 通常不需要 skipFonts
      },
      {
        width: CONTAINER_WIDTH,
        height: containerHeight,
        // 移除 fontEmbedCSS，依賴 modern-screenshot 自動處理
      }
    );
  };

  // 批次下載 (清理版：改用 domToPng)
  const handleDownloadAll = async () => {
    if (!exportContainerRef.current) {
      alert("組件載入中，請稍候...");
      return;
    }
    setIsZipping(true);
    let zip = new JSZip();
    try {
      const pageElements = exportContainerRef.current.children;

      // 字型 CSS 只建一次（內部快取），全部頁面共用；建置失敗時退回套件預設內嵌流程
      let fontCssText = null;
      try {
        fontCssText = await getFontCssText(isSiteTheme ? "site" : fontFamily);
      } catch (e) {
        console.warn('Font cssText unavailable, falling back to default font embedding:', e);
      }

      for (let i = 0; i < pageElements.length; i++) {
        console.log(`處理中: ${i + 1}/${pageElements.length}`);

        const dataUrl = await domToPng(pageElements[i], {
          scale: 2,
          quality: 0.95,
          width: CONTAINER_WIDTH,
          height: containerHeight,
          style: { transform: "none", margin: 0 },
          ...(fontCssText ? { font: { cssText: fontCssText } } : {}),
          features: {
            fixSvgXmlDecode: false,
          }
        });
        
        const base64Data = dataUrl.split(",")[1];
        zip.file(`${title}_p${i + 1}.png`, base64Data, { base64: true });
        
        // 短暫等待，避免連續匯出時介面卡住
        await new Promise((resolve) => setTimeout(resolve, 50));
      }

      const content = await zip.generateAsync({
        type: "blob",
        compression: "STORE",
      });
      saveAs(content, `${title || "novel"}_全集.zip`);
    } catch (err) {
      console.error(err);
      alert("打包失敗，請重試");
    } finally {
      zip = null;
      setIsZipping(false);
    }
  };

  return (
    <Layout
      title="文手排版助手"
      icon={Type}
      onBack={onBack}
      sidebar={
        <>
          <div className="glass-tabstrip flex gap-1 p-2">
            <button
              onClick={() => setActiveTab("content")}
              className={`glass-btn flex-1 py-2.5 text-sm font-medium flex justify-center items-center gap-2 rounded-full ${activeTab === "content"
                ? "text-gray-900 bg-white/85 shadow"
                : "text-gray-500 hover:bg-white/50"
                }`}
            >
              <Type size={16} /> 內容
            </button>
            <button
              onClick={() => setActiveTab("style")}
              className={`glass-btn flex-1 py-2.5 text-sm font-medium flex justify-center items-center gap-2 rounded-full ${activeTab === "style"
                ? "text-gray-900 bg-white/85 shadow"
                : "text-gray-500 hover:bg-white/50"
                }`}
            >
              <Palette size={16} /> 外觀
            </button>
            <button
              onClick={() => setActiveTab("watermark")}
              className={`glass-btn flex-1 py-2.5 text-sm font-medium flex justify-center items-center gap-2 rounded-full ${activeTab === "watermark"
                ? "text-gray-900 bg-white/85 shadow"
                : "text-gray-500 hover:bg-white/50"
                }`}
            >
              <Stamp size={16} /> 防盜
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-6">
            {/* Sidebar Content */}
            {activeTab === "content" && (
              <ContentPanel
                title={title}
                setTitle={setTitle}
                author={author}
                setAuthor={setAuthor}
                showQrCode={showQrCode}
                setShowQrCode={setShowQrCode}
                qrCodeContent={qrCodeContent}
                setQrCodeContent={setQrCodeContent}
                qrCodeLabel={qrCodeLabel}
                setQrCodeLabel={setQrCodeLabel}
                handleFileUpload={handleFileUpload}
                text={text}
                setText={setText}
                textAreaRef={textAreaRef}
                insertFormat={insertFormat}
                keepSentences={keepSentences}
                setKeepSentences={setKeepSentences}
                autoIndent={autoIndent}
                setAutoIndent={setAutoIndent}
                pages={pages}
                isCalculating={isCalculating}
              />
            )}

            {activeTab === "style" && (
              <StylePanel
                aspectRatio={aspectRatio}
                setAspectRatio={setAspectRatio}
                theme={theme}
                setTheme={setTheme}
                fontFamily={fontFamily}
                setFontFamily={setFontFamily}
                fontSize={fontSize}
                setFontSize={setFontSize}
                lineHeight={lineHeight}
                setLineHeight={setLineHeight}
                textAlign={textAlign}
                setTextAlign={setTextAlign}
              />
            )}

            {activeTab === "watermark" && (
              <WatermarkPanel
                watermarkText={watermarkText}
                setWatermarkText={setWatermarkText}
                author={author}
                watermarkType={watermarkType}
                setWatermarkType={setWatermarkType}
                watermarkOpacity={watermarkOpacity}
                setWatermarkOpacity={setWatermarkOpacity}
              />
            )}
          </div>

          <div className="glass-bar p-4 space-y-3">
            {/* 分頁切換 */}
            {pages.length > 1 && (
              <div className="glass-well flex items-center justify-between p-2 rounded-full">
                <button
                  onClick={() => setCurrentPage((p) => Math.max(0, p - 1))}
                  disabled={currentPage === 0}
                  className="glass-btn p-1 rounded-full hover:bg-white/70 disabled:opacity-30"
                >
                  <ChevronLeft size={20} />
                </button>
                <span className="text-sm text-gray-600">
                  Page {currentPage + 1} / {pages.length}
                </span>
                <button
                  onClick={() =>
                    setCurrentPage((p) => Math.min(pages.length - 1, p + 1))
                  }
                  disabled={currentPage === pages.length - 1}
                  className="glass-btn p-1 rounded-full hover:bg-white/70 disabled:opacity-30"
                >
                  <ChevronRight size={20} />
                </button>
              </div>
            )}
            {/* 下載按鈕 */}
            <div className="flex gap-2">
              <button
                onClick={onDownloadClick}
                disabled={isGenerating}
                className="glass-btn-solid flex-1 py-3 px-3 rounded-full flex items-center justify-center gap-2 font-bold text-white bg-black/70 hover:bg-black/80 disabled:opacity-50"
              >
                {isGenerating ? (
                  <Loader2 className="animate-spin" size={18} />
                ) : (
                  <Download size={18} />
                )}{" "}
                下載此頁
              </button>
              <button
                onClick={handleDownloadAll}
                disabled={isGenerating || isZipping}
                className="glass-btn-solid flex-1 py-3 px-3 rounded-full flex items-center justify-center gap-2 font-bold text-white bg-black/70 hover:bg-black/80 disabled:opacity-50"
              >
                {isZipping ? (
                  <Loader2 className="animate-spin" size={18} />
                ) : (
                  <Archive size={18} />
                )}{" "}
                打包全部
              </button>
            </div>
          </div>
        </>
      }
    >
      <GlobalStyles />
      <div
        className="fixed left-[-9999px] top-0 pointer-events-none opacity-0"
        ref={exportContainerRef}
      >
        {pages.map((p, i) => (
          <WatermarkCard
            key={i}
            pageText={p}
            pageIndex={i}
            totalPages={pages.length}
            width={CONTAINER_WIDTH}
            height={containerHeight}
            layoutConfig={layoutConfig}
            theme={THEMES[theme]}
            fontStyle={FONT_STYLES[effFontFamily]}
            fontSize={effFontSize}
            lineHeight={effLineHeight}
            textAlign={textAlign}
            watermarkSettings={{
              type: watermarkType,
              opacity: watermarkOpacity,
              text: watermarkText,
            }}
            meta={{ title, author, date: new Date().toLocaleDateString() }}
            qrSettings={{
              show: showQrCode,
              dataUrl: qrCodeDataUrl,
              label: qrCodeLabel,
            }}
          />
        ))}
      </div>

      <PreviewCanvas
        contentWidth={CONTAINER_WIDTH}
        contentHeight={containerHeight}
      >
        <div ref={previewRef} className="h-full w-full">
          <WatermarkCard
            pageText={pages[currentPage] || ""}
            pageIndex={currentPage}
            totalPages={pages.length}
            width={CONTAINER_WIDTH}
            height={containerHeight}
            layoutConfig={layoutConfig}
            theme={THEMES[theme]}
            fontStyle={FONT_STYLES[effFontFamily]}
            fontSize={effFontSize}
            lineHeight={effLineHeight}
            textAlign={textAlign}
            watermarkSettings={{
              type: watermarkType,
              opacity: watermarkOpacity,
              text: watermarkText,
            }}
            meta={{ title, author, date: new Date().toLocaleDateString() }}
            qrSettings={{
              show: showQrCode,
              dataUrl: qrCodeDataUrl,
              label: qrCodeLabel,
            }}
          />
        </div>
      </PreviewCanvas>
    </Layout>
  );
};

export default WatermarkGenerator;
