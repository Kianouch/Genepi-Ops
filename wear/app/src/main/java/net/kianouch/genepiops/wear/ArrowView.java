package net.kianouch.genepiops.wear;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.view.View;

/** Flèche de boussole : pointe vers un pote (angle en degrés, 0 = droit devant). Grise si la direction est inconnue. */
public class ArrowView extends View {
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path path = new Path();
    private float angle = 0;
    private boolean known = false;

    public ArrowView(Context ctx, int color) {
        super(ctx);
        fill.setColor(color);
        fill.setStyle(Paint.Style.FILL);
        ring.setColor(Color.argb(90, 255, 255, 255));
        ring.setStyle(Paint.Style.STROKE);
        ring.setStrokeWidth(3);
    }

    public void set(float degrees, boolean known) {
        this.angle = degrees;
        this.known = known;
        invalidate();
    }

    @Override
    protected void onDraw(Canvas c) {
        float w = getWidth(), h = getHeight();
        float r = Math.min(w, h) / 2f - 3;
        c.drawCircle(w / 2f, h / 2f, r, ring);
        if (!known) {
            Paint p = new Paint(fill);
            p.setColor(Color.GRAY);
            c.drawCircle(w / 2f, h / 2f, r / 4f, p);
            return;
        }
        c.save();
        c.rotate(angle, w / 2f, h / 2f);
        path.reset();
        path.moveTo(w / 2f, h / 2f - r * 0.85f);
        path.lineTo(w / 2f + r * 0.45f, h / 2f + r * 0.55f);
        path.lineTo(w / 2f, h / 2f + r * 0.25f);
        path.lineTo(w / 2f - r * 0.45f, h / 2f + r * 0.55f);
        path.close();
        c.drawPath(path, fill);
        c.restore();
    }
}
