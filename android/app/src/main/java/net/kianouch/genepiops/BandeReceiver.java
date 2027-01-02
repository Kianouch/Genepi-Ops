package net.kianouch.genepiops;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Relance les notifs de la bande : téléphone redémarré, appli mise à jour, ou contrôle périodique. */
public class BandeReceiver extends BroadcastReceiver {

    static final String WATCHDOG = "net.kianouch.genepiops.WATCHDOG";

    @Override
    public void onReceive(Context context, Intent intent) {
        BandeService.start(context);
    }
}
