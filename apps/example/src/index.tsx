import {
  Application,
  renderRoot,
  ViewController,
  Window,
} from "nitro-ui-renderer";
import { App } from "./App";

Application.registerRoot((scene) => {
  const viewController = new ViewController();

  viewController.view.setBackgroundColor(0xffffffff);

  const window = new Window(scene, viewController);
  window.showSplashScreen('launch_screen');
  const onReady = () => window.hideSplashScreen();
  const unmount = renderRoot(<App onReady={onReady} />, viewController);
  window.addOnClosedListener(unmount);

  return window;
});
