#pragma once

#include <NitroUIRuntimeCoreCxx/JSRuntime.hpp>

/** Registers the renderer and navigation HybridClasses. */
void NitroUIRegisterUIClasses();

/** The layout bindings, and the static framework if the app registered one. */
margelo::nitro::runtime::RuntimeBindings NitroUIGetUIBindings();
