import { useEffect } from 'react';
import { AppRegistry, Text, View } from 'react-native';

/** Uses nothing from the rest of the app, because any part of it may be what failed to load. */
function StartupCrash() {
  useEffect(() => {
    try { require('expo-splash-screen').hide(); } catch { /* it may be what failed */ }
  }, []);
  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: '#fff' }}>
      <Text style={{ fontSize: 18, fontWeight: '600', textAlign: 'center' }}>The app could not start</Text>
      <Text style={{ fontSize: 15, marginTop: 8, textAlign: 'center' }}>
        We have recorded the problem. Close the app and open it again. If this keeps happening, install the latest version. Bills waiting to be sent are still saved on this phone.
      </Text>
    </View>
  );
}

/** Takes the place of the app's first screen. */
export const show = () => { AppRegistry.registerComponent('main', () => StartupCrash); };
