import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Platform, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

const SHOW = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
const HIDE = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

/**
 * Shrinks what is inside it while the keyboard is open, so fields and Save buttons stay visible.
 * Android draws the app edge to edge and no longer does this itself, and React Native's
 * KeyboardAvoidingView leaves a gap there after the keyboard closes.
 */
export function KeyboardArea({ children, backgroundColor, dialog }: { children: ReactNode; backgroundColor?: string; dialog?: boolean }) {
  const view = useRef<View>(null);
  const top = useContext(SafeAreaInsetsContext)?.top ?? 0;
  // Android measures a page from under the status bar, but dialogs and the keyboard from the top of the screen
  const above = Platform.OS === 'android' && !dialog ? top : 0;
  const [covered, setCovered] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener(SHOW, ({ endCoordinates }) => {
      view.current?.measureInWindow((_x, y, _width, height) => setCovered(Math.max(0, above + y + height - endCoordinates.screenY)));
    });
    const hide = Keyboard.addListener(HIDE, () => setCovered(0));
    return () => { show.remove(); hide.remove(); };
  }, [above]);
  return <View ref={view} collapsable={false} style={{ flex: 1, backgroundColor, paddingBottom: covered }}>{children}</View>;
}

/** Space a bar at the bottom of the screen needs to stay clear of the phone's gesture bar. */
export function useBottomSpace(): number {
  const bottom = useContext(SafeAreaInsetsContext)?.bottom ?? 0;
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener(SHOW, () => setTyping(true));
    const hide = Keyboard.addListener(HIDE, () => setTyping(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  return typing ? 0 : bottom;
}
