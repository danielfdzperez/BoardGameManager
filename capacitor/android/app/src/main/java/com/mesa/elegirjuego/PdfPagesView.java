package com.mesa.elegirjuego;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.pdf.PdfRenderer;
import android.os.Handler;
import android.os.Looper;
import android.util.Size;
import android.view.GestureDetector;
import android.view.MotionEvent;
import android.view.ScaleGestureDetector;
import android.view.View;
import android.widget.OverScroller;

import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Páginas de un PDF una debajo de otra, con desplazamiento, pellizco y doble toque para ampliar.
 * PdfRenderer solo permite una página abierta a la vez, así que todo el dibujo de páginas va en un único hilo.
 * Solo se conservan en memoria las páginas visibles y sus vecinas.
 */
class PdfPagesView extends View {

    private static final float MAXIMUM_ZOOM = 5f;
    private static final float DOUBLE_TAP_ZOOM = 2.5f;
    private static final int MAXIMUM_BITMAP_WIDTH = 2160;

    private final PdfRenderer renderer;
    private final Size[] pageSizes;
    private final ExecutorService renderThread = Executors.newSingleThreadExecutor();
    private final Handler mainThread = new Handler(Looper.getMainLooper());
    private final Map<Integer, Bitmap> pageBitmaps = new HashMap<>();
    private final Set<Integer> pendingPages = new HashSet<>();
    private final Paint bitmapPaint = new Paint(Paint.FILTER_BITMAP_FLAG);
    private final Paint blankPagePaint = new Paint();
    private final RectF pageBounds = new RectF();
    private final OverScroller scroller;
    private final ScaleGestureDetector scaleDetector;
    private final GestureDetector gestureDetector;
    private final float pageGap;

    private float zoom = 1f;
    private float scrollLeft;
    private float scrollTop;
    private int firstVisiblePage;
    private int lastVisiblePage;
    private boolean released;

    PdfPagesView(Context context, PdfRenderer renderer) {
        super(context);
        this.renderer = renderer;
        this.pageGap = 8 * getResources().getDisplayMetrics().density;
        this.blankPagePaint.setColor(Color.WHITE);
        this.scroller = new OverScroller(context);
        pageSizes = new Size[renderer.getPageCount()];
        for (int pageIndex = 0; pageIndex < pageSizes.length; pageIndex++) {
            try (PdfRenderer.Page page = renderer.openPage(pageIndex)) {
                pageSizes[pageIndex] = new Size(page.getWidth(), page.getHeight());
            }
        }
        scaleDetector = new ScaleGestureDetector(context, new ScaleGestureDetector.SimpleOnScaleGestureListener() {
            @Override
            public boolean onScale(ScaleGestureDetector detector) {
                zoomTo(zoom * detector.getScaleFactor(), detector.getFocusX(), detector.getFocusY());
                return true;
            }
        });
        gestureDetector = new GestureDetector(context, new GestureDetector.SimpleOnGestureListener() {
            @Override
            public boolean onDown(MotionEvent event) {
                scroller.forceFinished(true);
                return true;
            }

            @Override
            public boolean onScroll(MotionEvent start, MotionEvent current, float distanceX, float distanceY) {
                scrollLeft += distanceX;
                scrollTop += distanceY;
                clampScroll();
                invalidate();
                return true;
            }

            @Override
            public boolean onFling(MotionEvent start, MotionEvent current, float velocityX, float velocityY) {
                scroller.fling((int) scrollLeft, (int) scrollTop, (int) -velocityX, (int) -velocityY,
                        0, (int) maximumScrollLeft(), 0, (int) maximumScrollTop());
                postInvalidateOnAnimation();
                return true;
            }

            @Override
            public boolean onDoubleTap(MotionEvent event) {
                zoomTo(zoom > 1.01f ? 1f : DOUBLE_TAP_ZOOM, event.getX(), event.getY());
                return true;
            }
        });
    }

    @Override
    public boolean onTouchEvent(MotionEvent event) {
        scaleDetector.onTouchEvent(event);
        if (!scaleDetector.isInProgress()) gestureDetector.onTouchEvent(event);
        return true;
    }

    @Override
    public void computeScroll() {
        if (scroller.computeScrollOffset()) {
            scrollLeft = scroller.getCurrX();
            scrollTop = scroller.getCurrY();
            clampScroll();
            postInvalidateOnAnimation();
        }
    }

    @Override
    protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
        if (width != oldWidth) pageBitmaps.clear();
        clampScroll();
    }

    @Override
    protected void onDraw(Canvas canvas) {
        if (getWidth() == 0) return;
        float documentHeight = documentHeight();
        float verticalMargin = Math.max(0, (getHeight() - documentHeight * zoom) / 2);
        float pageTop = 0;
        firstVisiblePage = -1;
        for (int pageIndex = 0; pageIndex < pageSizes.length; pageIndex++) {
            float pageHeight = pageHeight(pageIndex);
            float top = pageTop * zoom - scrollTop + verticalMargin;
            float bottom = (pageTop + pageHeight) * zoom - scrollTop + verticalMargin;
            pageTop += pageHeight + pageGap;
            if (bottom < 0 || top > getHeight()) continue;
            if (firstVisiblePage < 0) firstVisiblePage = pageIndex;
            lastVisiblePage = pageIndex;
            pageBounds.set(-scrollLeft, top, getWidth() * zoom - scrollLeft, bottom);
            Bitmap bitmap = pageBitmaps.get(pageIndex);
            if (bitmap == null) {
                canvas.drawRect(pageBounds, blankPagePaint);
                requestPage(pageIndex);
            } else {
                canvas.drawBitmap(bitmap, null, pageBounds, bitmapPaint);
            }
        }
        pageBitmaps.keySet().removeIf(pageIndex -> pageIndex < firstVisiblePage - 1 || pageIndex > lastVisiblePage + 1);
    }

    /** Cierra el documento. Se hace en el hilo de dibujo para no cortar una página a medias. */
    void release() {
        released = true;
        renderThread.execute(renderer::close);
        renderThread.shutdown();
        pageBitmaps.clear();
    }

    private void requestPage(int pageIndex) {
        if (released || !pendingPages.add(pageIndex)) return;
        // El doble del ancho de la pantalla: se sigue leyendo con nitidez al ampliar.
        final int bitmapWidth = Math.min(getWidth() * 2, MAXIMUM_BITMAP_WIDTH);
        final int bitmapHeight = Math.max(1, Math.round(bitmapWidth * (float) pageSizes[pageIndex].getHeight() / pageSizes[pageIndex].getWidth()));
        renderThread.execute(() -> {
            Bitmap bitmap = Bitmap.createBitmap(bitmapWidth, bitmapHeight, Bitmap.Config.ARGB_8888);
            bitmap.eraseColor(Color.WHITE);
            try (PdfRenderer.Page page = renderer.openPage(pageIndex)) {
                page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
            }
            mainThread.post(() -> {
                pendingPages.remove(pageIndex);
                if (released) return;
                pageBitmaps.put(pageIndex, bitmap);
                invalidate();
            });
        });
    }

    private void zoomTo(float requestedZoom, float focusX, float focusY) {
        float newZoom = Math.max(1f, Math.min(MAXIMUM_ZOOM, requestedZoom));
        float verticalMargin = Math.max(0, (getHeight() - documentHeight() * zoom) / 2);
        float documentX = (scrollLeft + focusX) / zoom;
        float documentY = (scrollTop + focusY - verticalMargin) / zoom;
        zoom = newZoom;
        scrollLeft = documentX * zoom - focusX;
        scrollTop = documentY * zoom - focusY;
        clampScroll();
        invalidate();
    }

    private float pageHeight(int pageIndex) {
        return getWidth() * (float) pageSizes[pageIndex].getHeight() / pageSizes[pageIndex].getWidth();
    }

    private float documentHeight() {
        float height = 0;
        for (int pageIndex = 0; pageIndex < pageSizes.length; pageIndex++) height += pageHeight(pageIndex) + pageGap;
        return Math.max(0, height - pageGap);
    }

    private float maximumScrollLeft() {
        return Math.max(0, getWidth() * zoom - getWidth());
    }

    private float maximumScrollTop() {
        return Math.max(0, documentHeight() * zoom - getHeight());
    }

    private void clampScroll() {
        scrollLeft = Math.max(0, Math.min(scrollLeft, maximumScrollLeft()));
        scrollTop = Math.max(0, Math.min(scrollTop, maximumScrollTop()));
    }
}
