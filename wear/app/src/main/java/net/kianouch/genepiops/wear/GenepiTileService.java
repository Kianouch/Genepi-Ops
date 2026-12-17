package net.kianouch.genepiops.wear;

import androidx.wear.protolayout.ActionBuilders;
import androidx.wear.protolayout.ColorBuilders;
import androidx.wear.protolayout.DimensionBuilders;
import androidx.wear.protolayout.LayoutElementBuilders;
import androidx.wear.protolayout.ModifiersBuilders;
import androidx.wear.protolayout.ResourceBuilders;
import androidx.wear.protolayout.TimelineBuilders;
import androidx.wear.tiles.RequestBuilders;
import androidx.wear.tiles.TileBuilders;
import androidx.wear.tiles.TileService;

import com.google.common.util.concurrent.Futures;
import com.google.common.util.concurrent.ListenableFuture;

import org.json.JSONArray;
import org.json.JSONObject;

/** Tuile « Génépi Ops » : trois gros boutons (Tournée, Messages, Potes) à un glissement du cadran. */
public class GenepiTileService extends TileService {
    private static final String RES_VERSION = "1";

    @Override
    protected ListenableFuture<TileBuilders.Tile> onTileRequest(RequestBuilders.TileRequest request) {
        LayoutElementBuilders.Column.Builder col = new LayoutElementBuilders.Column.Builder()
            .setHorizontalAlignment(LayoutElementBuilders.HORIZONTAL_ALIGN_CENTER)
            .addContent(text("🥃 Génépi Ops", 14, 0xFFFFFFFF))
            .addContent(spacer(6))
            .addContent(chip("🥃 Tournée !", "tournee", 0xFFC0CA33, 0xFF000000))
            .addContent(spacer(5))
            .addContent(chip("💬 Messages", "messages", 0xFF263238, 0xFFFFFFFF))
            .addContent(spacer(5))
            .addContent(chip("🧭 Potes", "potes", 0xFF263238, 0xFFFFFFFF));
        String rdv = nextRdv();
        if (rdv != null) col.addContent(spacer(5)).addContent(text(rdv, 11, 0xFF4FC3F7));

        LayoutElementBuilders.Box root = new LayoutElementBuilders.Box.Builder()
            .setWidth(DimensionBuilders.expand())
            .setHeight(DimensionBuilders.expand())
            .setVerticalAlignment(LayoutElementBuilders.VERTICAL_ALIGN_CENTER)
            .setHorizontalAlignment(LayoutElementBuilders.HORIZONTAL_ALIGN_CENTER)
            .addContent(col.build())
            .build();

        TileBuilders.Tile tile = new TileBuilders.Tile.Builder()
            .setResourcesVersion(RES_VERSION)
            .setFreshnessIntervalMillis(15 * 60 * 1000)
            .setTileTimeline(TimelineBuilders.Timeline.fromLayoutElement(root))
            .build();
        return Futures.immediateFuture(tile);
    }

    @Override
    protected ListenableFuture<ResourceBuilders.Resources> onTileResourcesRequest(RequestBuilders.ResourcesRequest request) {
        return Futures.immediateFuture(new ResourceBuilders.Resources.Builder().setVersion(RES_VERSION).build());
    }

    /** Prochain RDV, d'après la dernière réponse du serveur gardée par l'appli. */
    private String nextRdv() {
        JSONObject data = new Api(this).cached();
        JSONArray r = data == null ? null : data.optJSONArray("rdvs");
        long now = System.currentTimeMillis();
        JSONObject best = null;
        for (int i = 0; r != null && i < r.length(); i++) {
            JSONObject x = r.optJSONObject(i);
            if (x.optLong("until") > now && (best == null || x.optLong("until") < best.optLong("until"))) best = x;
        }
        return best == null ? null : "📍 " + best.optString("place") + " à " + best.optString("time");
    }

    private LayoutElementBuilders.LayoutElement text(String s, float sp, int color) {
        return new LayoutElementBuilders.Text.Builder()
            .setText(s)
            .setMaxLines(2)
            .setFontStyle(new LayoutElementBuilders.FontStyle.Builder()
                .setSize(DimensionBuilders.sp(sp))
                .setColor(ColorBuilders.argb(color))
                .build())
            .build();
    }

    private LayoutElementBuilders.LayoutElement spacer(float dp) {
        return new LayoutElementBuilders.Spacer.Builder().setHeight(DimensionBuilders.dp(dp)).build();
    }

    private LayoutElementBuilders.LayoutElement chip(String label, String screen, int bg, int fg) {
        ActionBuilders.LaunchAction open = new ActionBuilders.LaunchAction.Builder()
            .setAndroidActivity(new ActionBuilders.AndroidActivity.Builder()
                .setPackageName(getPackageName())
                .setClassName(MainActivity.class.getName())
                .addKeyToExtraMapping("screen", new ActionBuilders.AndroidStringExtra.Builder().setValue(screen).build())
                .build())
            .build();
        return new LayoutElementBuilders.Box.Builder()
            .setWidth(DimensionBuilders.dp(150))
            .setHeight(DimensionBuilders.dp(38))
            .setHorizontalAlignment(LayoutElementBuilders.HORIZONTAL_ALIGN_CENTER)
            .setVerticalAlignment(LayoutElementBuilders.VERTICAL_ALIGN_CENTER)
            .setModifiers(new ModifiersBuilders.Modifiers.Builder()
                .setBackground(new ModifiersBuilders.Background.Builder()
                    .setColor(ColorBuilders.argb(bg))
                    .setCorner(new ModifiersBuilders.Corner.Builder().setRadius(DimensionBuilders.dp(19)).build())
                    .build())
                .setClickable(new ModifiersBuilders.Clickable.Builder().setId(screen).setOnClick(open).build())
                .build())
            .addContent(text(label, 15, fg))
            .build();
    }
}
